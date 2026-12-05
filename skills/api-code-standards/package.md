# Package: the self-contained API

The API package holds every use case of the backend: data access, business rules, transactions and side effects. A **host** (an HTTP server, an RPC router, a worker, a script, a test) is a thin shell around it that decodes input, calls a service and maps the result to its own output. Any framework can be the host, so the package never depends on one.

## Layers inside the package

Dependencies point down only:

```
services   use cases: orchestration, transactions, authorization, domain errors
   ↓
repos / queries   data access (see data-access.md)
   ↓
Database   connection pool, runQuery, runTransaction (see database.md)
```

Beside them sit `errors/` (domain errors), `schemas/` (input and output contracts), `context/` (request context such as the current actor), `config/` and the adapters for external systems (mail, storage, queues).

## Boundary

1. **The package imports no HTTP or RPC framework, and nothing in it knows about headers, cookies or request objects.** The one piece of HTTP it carries is the `status` on each domain error (see `errors.md`).
2. **The public surface is the services, the composed `ApiLayer` and `JobsLayer`, the domain errors, the schemas and the context services, plus the row and result types services return.** A type may cross the boundary; an implementation may not. Repos, queries, steps, rules and `Database` stay internal, so every caller goes through a use case or a job.
3. **The package entry exports exactly that surface; the `exports` map in `package.json` lists no internal folder.**

## Composition

4. **Every service class carries `static readonly layer`; the package exports `ApiLayer` with every use case service and `JobsLayer` with every `<Domain>Jobs` service (`services.md` #14), both built on one infrastructure layer.** A host provides the layer for what it runs:

   ```ts
   // src/index.ts
   const InfraLayer = Layer.mergeAll(RepoLayer, QueryLayer, Mailer.layer).pipe(Layer.provide(Database.layer));

   export const ApiLayer = Layer.mergeAll(UserService.layer, InvitationService.layer).pipe(Layer.provideMerge(InfraLayer));
   export const JobsLayer = Layer.mergeAll(InvitationJobs.layer).pipe(Layer.provide(InfraLayer));
   ```

   A process that runs both provides `Layer.mergeAll(ApiLayer, JobsLayer)`; the shared `InfraLayer` reference is built once, so it still uses one pool.

   `ApiLayer` uses `provideMerge` so the repos `resolveActor` reads (`schemas.md` #6) are in the host's runtime, on the same pool; the repo tags stay unexported, so a host still cannot call them. What is per request is the `CurrentActor`, provided by `provideRequestContext`. `JobsLayer` never resolves an actor: a job runs without one.

5. **Configuration is read through Effect `Config` inside the layer that needs it; code reads `process.env` nowhere.** `Database.layer` reads the connection string, `Mailer.layer` its credentials, and a host supplies config through a `ConfigProvider` when it needs to.
6. **Each external system (mail, object storage, payment, queue) is its own service with a real layer and, where tests need it, a `layerTest`; services call the adapter, never the vendor SDK.** An adapter's contract states what happens when its system is down — retry, a domain error, or a defect — so the service's tolerable handling (`services.md` #4) rests on a decision, never an accident.

## What a host does

An HTTP host builds one runtime from `ApiLayer` at startup, so a job is a type error there; then for each call it decodes the input with the package's schema (a failure is the uniform 400 of `schemas.md` #2), provides the credential string and the decoded request facts from its transport (the package resolves the actor with its `resolveActor` step — see `schemas.md` #6, #10), runs the service method and maps each error tag to its own response.

```ts
// HTTP host (Hono)
const runtime = ManagedRuntime.make(ApiLayer);

app.post("/invitations", async (c) => {
  const decoded = Schema.decodeUnknownExit(InviteUserInput)(await c.req.json());
  if (Exit.isFailure(decoded)) return invalidInput(c, decoded.cause); // the one 400 shape, defined once at the host

  const exit = await runtime.runPromiseExit(
    InvitationService.use((s) => s.inviteUser(decoded.value)).pipe(
      provideRequestContext({
        credential: c.req.header("authorization")?.replace(/^Bearer /, "") ?? "",
        meta: { requestId: c.get("requestId"), ip: clientIp(c), userAgent: c.req.header("user-agent") },
      }),
    ),
  );
  return toResponse(c, exit); // domain error → its status, code and message; defect → 500
});

// defined once at the host; typed to DomainError so a leaked DatabaseError fails to compile (errors.md #8)
declare const toResponse: <A>(c: Context, exit: Exit.Exit<A, DomainError>) => Response;
```

`provideRequestContext` is exported by the package (`schemas.md` #6, #10): the host hands over one credential string and the decoded `RequestMeta`, and an empty or bad credential becomes `Unauthorized` before the use case runs.

```ts
// Worker or script host: same package, no HTTP, built from JobsLayer
await ManagedRuntime.make(JobsLayer).runPromise(
  InvitationJobs.use((s) => s.expireStaleInvitations()),
);
```

## Tests

7. **A use case is tested against the service with its dependencies replaced by layers, and the actor provided directly as `CurrentActor`.**
   - `Layer.mock(UserRepo)({ findUserById: … })` covers the methods the test exercises; `layerTest` covers adapters.
   - Providing `CurrentActor` directly keeps the test about the use case; the credential-to-actor path is covered once, by the `resolveActor` step's own tests (`schemas.md` #6).

   ```ts
   it.effect("rejects an invite when the seats are full", () =>
     Effect.gen(function* () {
       const service = yield* InvitationService;
       const error = yield* Effect.flip(service.inviteUser({ organizationId: "o1", email: "a@b.co" }));
       expect(error._tag).toBe("SeatLimitReached");
     }).pipe(
       Effect.provide(InvitationService.layer),
       Effect.provide(Layer.mergeAll(fakeRepos({ seats: 0, role: "admin" }), Mailer.layerTest)),
       Effect.provideService(CurrentActor, { userId: "u1" }),
     ),
   );
   ```

8. **Repos and queries are tested against a real, disposable database — a container or a reset schema.** A mock confirms the test author's assumption, not the statement: joins, left-join nullability and the list/count filter match are verified only by running the SQL. The mechanism is the repo's choice; the rule is not.
9. **Every error tag in a use case's inferred error union has a test that triggers it.** The inferred contract is the test oracle: `OrganizationNotFound | Forbidden | SeatLimitReached` means three tests minimum, and a union member with no test is a coverage hole visible in the type.

## Enforced by tooling

These rules are mechanical, so the package's lint config checks them and a review does not. A project adopting this standard adds the config below, scoped to the API package.

| Rule | Check |
|---|---|
| `package.md` #1 — no HTTP or RPC framework | `no-restricted-imports` on framework packages |
| `package.md` #3 — no deep imports into internal folders | the `exports` map, plus `eslint-plugin-boundaries` inside the monorepo |
| `package.md` #5 — no `process.env` | `no-restricted-syntax` |
| `services.md` #2 — no Drizzle builder in services | `no-restricted-imports` on `drizzle-orm`, in `src/services/**` |
| `services.md` #11 — no `new Date()` | `no-restricted-syntax` |
| `errors.md` #7 — nothing throws | `no-restricted-syntax` |
| `errors.md` #8 — every service method dies on `DatabaseError` | the typecheck, through the host handler typed to `DomainError` |
| `database.md` #1 — no imported `db` instance | `no-restricted-imports` on the module that creates the pool |

```js
// eslint.config.js — API package
{
  rules: {
    "no-restricted-syntax": ["error",
      { selector: "MemberExpression[object.name='process'][property.name='env']", message: "Read config through Effect Config (package.md #5)" },
      { selector: "NewExpression[callee.name='Date'][arguments.length=0]", message: "Read time through Clock (services.md #11)" },
      { selector: "ThrowStatement", message: "Fail with a domain error (errors.md #7)" },
    ],
    "no-restricted-imports": ["error", { patterns: [
      { group: ["hono", "hono/*", "@orpc/*", "express"], message: "The package imports no HTTP framework (package.md #1)" },
    ]}],
  },
},
{
  files: ["src/services/**"],
  rules: {
    "no-restricted-imports": ["error", { patterns: [
      { group: ["drizzle-orm", "drizzle-orm/*"], message: "Reach data through repos and queries (services.md #2)" },
    ]}],
  },
},
```
