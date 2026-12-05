---
name: api-code-standards
description: Code standards for self-contained TypeScript API packages built on Effect and Drizzle. Use when writing, reviewing or refactoring API code, adding a use case or service, a screen read (BFF), a repo or query, an error or input schema, or running statements and transactions.
---

# API code standards

The API package holds every use case and knows nothing about HTTP. A host decodes input, provides the request context, calls one service method and maps errors.

These rules are the ones that stop real bugs or keep code findable. Nothing else is mandated: write the obvious code. Add a rule only after a real bug or a real confusion.

Read [`database.md`](database.md) for any repo, query, transaction or pagination work. When reviewing, cite rules by file and number (`SKILL #6`, `database #4`).

Examples use **Effect 4** (`Context.Service`, `Schema.TaggedError`, `Effect.catchCause`). On Effect 3, translate the API; the rules stay the same.

## Layout

```
src/
  context/<name>.context.ts  CurrentActorContext, CurrentRequestContext, provideRequestContext
  services/
    <domain>.service.ts   one file per domain
    auth.service.ts       AuthService: resolveActor, GlobalRoles
    authorization.service.ts  AuthorizationService: the policies, require
    bff/<audience>.bff.ts one file per audience
  repos/<table>.repo.ts   one file per table          (database.md)
  queries/<root>.query.ts one file per root entity    (database.md)
  schemas/<domain>.schema.ts
  errors/<domain>.errors.ts, index.ts
```

A project that names these folders differently keeps its names.

## Services

1. **One file per domain, `src/services/<domain>.service.ts`. Each method on the service is one use case a host may call.**
   - Helpers the use cases share are plain functions in the same file.
   - Split a domain into a folder only when the file becomes hard to read (around 300+ lines).
   - `AuthService` and `AuthorizationService` are the exceptions: neither is exported or reachable from a host. `provideRequestContext` calls `AuthService` (#19); use cases call `AuthorizationService` (#5).
2. **A use case never calls another service's method. Shared logic is a helper function, exported from its domain file and never from the package.**
   - Calling a use case re-runs its authorization and opens a second transaction.
3. **Each method is `Effect.fn("<Service>.<method>")` and ends with `Effect.catchTag("DatabaseError", Effect.die)`.**
   - The name becomes the tracing span.
   - The catch keeps database failures out of the host's error union (#16).
4. **Sequential code is a generator (`Effect.fn`, `Effect.gen`), never a `pipe` chain of `flatMap` or `andThen`.**
   - `.pipe` is for applying combinators to a finished effect: `catchTag`, `provideService`, `timeout`, `retry`, a single `map`.
5. **Every use case that acts for someone starts with `yield* authorization.require("<action>", scope)`. Who may attempt each action is one policy in `AuthorizationService`.**
   - The policy map in `authorization.service.ts` is the whole permission matrix. Review access there, not across services.
   - Actions are the map's keys, so a misspelled action does not compile, and `Forbidden({ action })` always names a real policy.
   - Policies read role and membership fresh, from `CurrentActorContext` and the scope. Never from token claims or cached data. `super_admin` passes every action without being listed.
   - A policy answers only "may this actor attempt this action on this scope?" Rules that depend on the data (the last admin, a fetched row's scope under #6) stay in the use case.
   - Call `require` before `runTransaction`: it reads `CurrentActorContext`, and a transaction callback takes no services.
   - A host guard may reject early, but it never makes a request correct.
6. **In a scoped use case, every read and write carries the scope into the statement** (`WHERE id = ? AND organization_id = ?`), or checks a fetched row against it.
   - An authorization check that passes while the fetch ignores the scope is a cross-tenant leak.
7. **A read followed by a write, or more than one write, runs in one `runTransaction`** (`database #3`).
   - An invariant that must hold under concurrency (seat limits, one active invite per email) is enforced by the database: a constraint, a conditional write or a `ForUpdate` lock (`database #13`). A transaction alone does not stop two requests passing the same check.
8. **Side effects outside the database (mail, storage, queues) run after the commit. A failure is logged, not returned.**
   - Catch with `Effect.catchCauseIf((cause) => !Cause.hasInterruptsOnly(cause), …)`, so interruption still propagates.
9. **A required `find*` that returns `null` becomes a domain error in the use case** (`OrganizationNotFound`), never a `null` returned to the host.
10. **Time comes from Effect's `Clock`, never `new Date()`.** Tests then control it.
11. **A method that does not require `CurrentActorContext` runs for anyone. Only a worker or cron host calls it, never a public route.**

```ts
// src/services/organization-member.service.ts

const make = Effect.gen(function* () {
  const { runTransaction } = yield* Database;
  const authorization = yield* AuthorizationService;
  const organizationRepo = yield* OrganizationRepo;
  const memberRepo = yield* OrganizationMemberRepo;
  const mailer = yield* Mailer;

  return {
    addMember: Effect.fn("OrganizationMemberService.addMember")(
      function* (input: AddMemberInput) {
        yield* authorization.require("addOrganizationMember", { organizationId: input.organizationId }); // #5

        const member = yield* runTransaction((tx) =>
          Effect.gen(function* () {
            // the row lock serializes concurrent adds, so the seat count cannot race (#7)
            const organization = yield* organizationRepo.findOrganizationByIdForUpdate(input.organizationId, tx);
            if (!organization) return yield* new OrganizationNotFound({ organizationId: input.organizationId });

            const used = yield* memberRepo.countOrganizationMembersByOrganizationId({ organizationId: organization.id }, tx);
            if (used >= organization.seats) return yield* new SeatLimitReached({ seats: organization.seats });

            return yield* memberRepo.createOrganizationMember(
              { data: { organizationId: organization.id, userId: input.userId, role: input.role } },
              tx,
            );
          }),
        );

        // after the commit; a failed mail is logged, not returned (#8)
        yield* mailer.sendMemberAdded(member).pipe(
          Effect.catchCauseIf(
            (cause) => !Cause.hasInterruptsOnly(cause),
            (cause) => Effect.logError("Failed to send member-added email", cause),
          ),
        );
        return member;
      },
      Effect.catchTag("DatabaseError", Effect.die),
    ),
  };
});

export class OrganizationMemberService extends Context.Service<OrganizationMemberService>()(
  "@app/services/OrganizationMemberService",
  { make },
) {
  static readonly layer = Layer.effect(OrganizationMemberService, OrganizationMemberService.make);
}
```

The inferred type of `addMember` is its contract: `Effect<OrganizationMember, OrganizationNotFound | Forbidden | SeatLimitReached, CurrentActorContext>`.

```ts
// src/services/authorization.service.ts
export type Scope = { readonly organizationId?: string };
type Policy = (actor: Actor, scope: Scope) => Effect.Effect<boolean, DatabaseError>;

const globalRole = (...roles: ReadonlyArray<GlobalRole>): Policy => (actor) =>
  Effect.succeed(actor.globalRole !== undefined && roles.includes(actor.globalRole));

const anyOf = (...policies: ReadonlyArray<Policy>): Policy => (actor, scope) =>
  Effect.gen(function* () {
    for (const policy of policies) if (yield* policy(actor, scope)) return true;
    return false;
  });

const make = Effect.gen(function* () {
  const memberRepo = yield* OrganizationMemberRepo;

  // read fresh: the actor is an admin of the scope's organization right now
  const organizationAdmin: Policy = (actor, scope) =>
    Effect.gen(function* () {
      if (scope.organizationId === undefined) return false;
      const membership = yield* memberRepo.findOrganizationMemberByUserIdAndOrganizationId(
        { userId: actor.userId, organizationId: scope.organizationId },
      );
      return membership?.role === "admin";
    });

  // the permission matrix
  const policies = {
    addOrganizationMember: anyOf(globalRole("product_admin"), organizationAdmin),
    removeOrganizationMember: globalRole("product_admin"),
  } satisfies Record<string, Policy>;

  return {
    require: Effect.fn("AuthorizationService.require")(
      function* (action: keyof typeof policies, scope: Scope = {}) {
        const actor = yield* CurrentActorContext;
        if (actor.globalRole === "super_admin") return;
        if (!(yield* policies[action](actor, scope))) return yield* new Forbidden({ action });
      },
      Effect.catchTag("DatabaseError", Effect.die),
    ),
  };
});

export class AuthorizationService extends Context.Service<AuthorizationService>()("@app/services/AuthorizationService", { make }) {
  static readonly layer = Layer.effect(AuthorizationService, AuthorizationService.make);
}
```

`ApiLayer` provides `AuthorizationService.layer` to the use case services and does not merge it, so a host cannot reach it.

## Screen reads (BFF)

A page view needs composed data in a shape that differs per audience: an admin dashboard's totals, an org portal's member list with stats.

12. **A screen read lives in `src/services/bff/<audience>.bff.ts`: one service per audience, one method per screen.**
    - Screens never appear in domain services, and a screen name never names a query file.
    - The host route stays thin: decode, provide context, call one method.
13. **A screen service only reads, and checks its own audience:** `globalRole` for platform staff, a fresh membership read for org audiences.
    - A write is a domain use case, wherever its route sits.
14. **Values a screen compares ("12 of 15 seats used") come from one statement. Independent tiles may come from separate statements run with `Effect.all`.**
    - Two statements see two snapshots, so a write between them skews compared values.

## Errors

15. **Each domain error is its own `Schema.TaggedError` with a `code` tag and a static `status`. One class per failure.**

    ```ts
    // src/errors/organization.errors.ts
    export class OrganizationNotFound extends Schema.TaggedError<OrganizationNotFound>()("OrganizationNotFound", {
      code: Schema.tag("ORGANIZATION_NOT_FOUND"),
      organizationId: Schema.String,
    }) {
      static readonly status = 404 as const;
      get status() { return OrganizationNotFound.status; }
    }
    ```

    - `_tag` is its identity inside Effect (`catchTag`). `code` is its identity on the wire.
    - `status` is static so a host can declare the error from the class alone, without an instance (#23).
    - Construct with fields only (`new OrganizationNotFound({ organizationId })`); `Schema.tag` fills `code`.
16. **Nothing in the package throws. Services fail with `return yield* new X(…)`.**
    - `DatabaseError` stays typed in repos and queries, and becomes a defect at the service boundary (#3).
    - `src/errors/index.ts` exports every error and their `DomainError` union.
17. **Authorization uses two shared errors: `Unauthorized` (no valid credential) and `Forbidden({ action })` (an actor without authority).**
    - Never split `Forbidden` by reason. That tells an attacker which check failed.
    - `Forbidden` is raised only by `AuthorizationService.require` (#5).

## Request context

Who is calling is part of the environment, not an argument.

18. **The host hands the package a credential string and a decoded `RequestMeta`. The package never sees headers, cookies or the request object.**
19. **`provideRequestContext` resolves the actor with `AuthService.resolveActor` and provides `CurrentActorContext` and `CurrentRequestContext`. Every failed resolution is the same `Unauthorized`.**
    - `AuthService` lives in `src/services/auth.service.ts` and owns everything about authentication: verifying the credential, reading the user live, mapping the role, and the `GlobalRoles` list. It never trusts token claims.
    - The actor carries identity only: `userId` and an optional `globalRole`. Organization roles are read fresh by each use case (#5).
    - A use case that acts for someone reads `yield* CurrentActorContext`, so a host that forgets the context fails to compile.
    - Context files are named `<name>.context.ts` and their classes `<Name>Context`. They hold types, tags and the provider, never logic.

```ts
// src/context/current-actor.context.ts
import type { GlobalRole } from "../services/auth.service";

export type Actor = { readonly userId: string; readonly globalRole?: GlobalRole };
export class CurrentActorContext extends Context.Service<CurrentActorContext, Actor>()("@app/context/CurrentActorContext") {}

// src/context/current-request.context.ts
export type RequestMeta = { readonly requestId: string; readonly ip?: string; readonly userAgent?: string };
export class CurrentRequestContext extends Context.Service<CurrentRequestContext, RequestMeta>()("@app/context/CurrentRequestContext") {}

// src/context/request.context.ts — the one thing a host calls per request
export const provideRequestContext =
  ({ credential, meta }: { credential: string; meta: RequestMeta }) =>
  <A, E, R>(self: Effect.Effect<A, E, R>) =>
    Effect.gen(function* () {
      const authService = yield* AuthService;
      const actor = yield* authService.resolveActor(credential);
      return yield* self.pipe(
        Effect.provideService(CurrentActorContext, actor),
        Effect.provideService(CurrentRequestContext, meta),
      );
    });
```

```ts
// src/services/auth.service.ts
export const GlobalRoles = ["product_admin", "super_admin"] as const;
export type GlobalRole = (typeof GlobalRoles)[number];
const isGlobalRole = (value: string): value is GlobalRole => (GlobalRoles as readonly string[]).includes(value);

const toActor = (user: User): Actor | null => {
  if (user.globalRole === null) return { userId: user.id };
  if (!isGlobalRole(user.globalRole)) return null; // an unknown role fails
  return { userId: user.id, globalRole: user.globalRole };
};

const make = Effect.gen(function* () {
  const userRepo = yield* UserRepo;
  return {
    resolveActor: Effect.fn("AuthService.resolveActor")(
      function* (credential: string) {
        if (credential === "") return yield* new Unauthorized();
        const userId = yield* verifyCredential(credential); // JWT verify or session lookup; failures → Unauthorized
        // the credential proves who it was issued to, not that the account is still live
        const user = yield* userRepo.findUserById(userId);
        if (!user || user.lockedAt) return yield* new Unauthorized();
        const actor = toActor(user);
        if (!actor) return yield* new Unauthorized();
        return actor;
      },
      Effect.catchTag("DatabaseError", Effect.die),
    ),
  };
});

export class AuthService extends Context.Service<AuthService>()("@app/services/AuthService", { make }) {
  static readonly layer = Layer.effect(AuthService, AuthService.make);
}
```

## Package and host

20. **The package imports no HTTP framework. It exports services, `ApiLayer`, schemas, errors and `context`. Repos and queries stay internal.**
21. **Config is read through Effect `Config` inside the layer that needs it. Nothing reads `process.env`.**
    - Each external system (mail, storage, payment) is its own service with a real layer and a test layer. Services call it, never the vendor SDK.
22. **Each use case input is an Effect `Schema` in `src/schemas/<domain>.schema.ts`. The host decodes it once at the edge, and a failed decode is one uniform 400.**
    - The service trusts the decoded type and checks business rules only.
    - A framework that takes Standard Schema gets `Schema.toStandardSchemaV1(Input)`.
23. **A host route is: decode, `provideRequestContext`, call one method, map errors with one handler typed to `DomainError`.**
    - Defects are logged once by the runtime wrapper and answered with a generic 500.
    - The route declares the errors its use case can fail with, built from the error classes (`defineErrors(...)`: `code` → `status` and a data schema of the fields), so the client and the API spec see them typed.
    - The run wrapper takes the same list and fails to compile when the use case's error union holds an error the list lacks. `Unauthorized` and `Forbidden` are declared once for every route.

```ts
// src/index.ts
const InfraLayer = Layer.mergeAll(RepoLayer, QueryLayer, Mailer.layer).pipe(Layer.provide(Database.layer));
export const ApiLayer = Layer.mergeAll(AuthService.layer, OrganizationMemberService.layer, AdminBff.layer).pipe(
  Layer.provide(InfraLayer),
);

// HTTP host (Hono)
const runtime = ManagedRuntime.make(ApiLayer);

app.post("/members", async (c) => {
  const decoded = Schema.decodeUnknownExit(AddMemberInput)(await c.req.json());
  if (Exit.isFailure(decoded)) return invalidInput(c, decoded.cause);

  const exit = await runtime.runPromiseExit(
    OrganizationMemberService.use((s) => s.addMember(decoded.value)).pipe(
      provideRequestContext({
        credential: c.req.header("authorization")?.replace(/^Bearer /, "") ?? "",
        meta: { requestId: c.get("requestId"), userAgent: c.req.header("user-agent") },
      }),
    ),
  );
  return toResponse(c, exit); // domain error → its status and code; defect → 500
});

// oRPC host: the declared list is the route's error contract (#23)
const changeRoleErrors = [OrganizationMemberNotFound, LastOrganizationAdmin] as const;

const changeRole = BaseRouter.route({ method: "PUT", path: "/{userId}/role" })
  .input(ChangeRoleTransport)
  .errors(defineErrors(...changeRoleErrors)) // typed errors for the client and OpenAPI
  .handler(({ input, context }) =>
    // compile error if changeOrganizationMemberRole can fail with an error not in the list
    runUseCase(changeRoleErrors, OrganizationMemberService.use((s) => s.changeOrganizationMemberRole(input)), context.reqHeaders),
  );
```

## Tests

24. **A use case test provides the service layer with mocked repos (`Layer.mock`) and `CurrentActorContext` directly. Every error tag in its inferred union has a test that triggers it.**
25. **Repos and queries are tested against a real, disposable database.** A mock cannot check a join or a filter.
26. **`AuthService.resolveActor` has its own tests:** a valid credential gives an actor, and each failure cause gives `Unauthorized`.
