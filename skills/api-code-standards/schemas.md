# Schemas and request context

## Input and output schemas

The package owns the contract of every use case, so a host reuses it instead of restating it.

1. **Each use case input is an Effect `Schema` in `src/schemas/<domain>.schema.ts`, named `<UseCase>Input`, with its type exported beside it:**

   ```ts
   export const InviteUserInput = Schema.Struct({
     organizationId: Schema.String,
     email: Schema.String.check(Schema.isPattern(/^[^@\s]+@[^@\s]+$/)),
   });
   export type InviteUserInput = typeof InviteUserInput.Type;
   ```

2. **A host decodes input once, at the edge, with the package's schema, and a failed decode is one uniform 400 on every route.**
   - The service takes the decoded type and trusts its shape; it checks business rules only.
   - The 400 body is `{ code: "INVALID_INPUT" }` plus the parser's field issues. Its shape is defined once at the host and never restated per route.
3. **A host whose framework takes Standard Schema (oRPC, Hono validators) passes `Schema.toStandardSchemaV1(InviteUserInput)`,** so the same schema validates every host.
4. **An output schema is written only when a host must serialize or document the result (an OpenAPI response, a public API) — and a screen service always writes one** (`bff.md` #5), because a screen's shape is itself the contract. Otherwise the output is the inferred row or query result type.

## Request context

Who is calling is part of the environment, not an argument.

5. **The host hands the package a credential — an opaque string, such as a session token or a JWT — and the decoded request facts of #10; the package never sees a cookie, header or request object.** Taking them out of their transport (stripping `Bearer `, reading a cookie or `x-forwarded-for`) is the host's job. What the package resolves it to is the `CurrentActor`:

   ```ts
   // src/context/current-actor.ts
   export const GlobalRoles = ["platform_admin", "support"] as const;
   export type GlobalRole = (typeof GlobalRoles)[number];
   export const isGlobalRole = (value: string): value is GlobalRole => (GlobalRoles as readonly string[]).includes(value);

   export type Actor = { readonly userId: string; readonly globalRole?: GlobalRole };
   export class CurrentActor extends Context.Service<CurrentActor, Actor>()("@app/context/CurrentActor") {}
   ```

6. **Identity is resolved by one `resolveActor` step in `src/services/auth/`, and every failed resolution is the same `Unauthorized` before the use case runs.**
   - Resolving who is calling is business logic (is the token valid, is the account live, which role is global), so it lives in `services/`. It is a step, not a use case (`services.md` #1): no host calls it, and it cannot require `CurrentActor` because it creates it.
   - `src/context/` holds only the request state (`CurrentActor`, `CurrentRequest`) and `provideRequestContext`, which calls the step and provides the result. It decides nothing.
   - The pure role mapping is a rule in `auth.rules.ts`; the step does the reads and failures. Neither is exported from the package.
   - One credential format, one step. When a second format arrives (a session table beside a JWT), turn the step into an `Auth` service with one layer per format, so a host picks the format by layer.
   - An empty, unknown, expired or locked credential fails **silently and uniformly**: no distinction between causes, never a use case running without an actor. A database failure is not a credential failure: `provideRequestContext` turns `DatabaseError` into a defect, as every use case does (`errors.md` #8).
   - `Unauthorized` is package-level, in no use case's inferred union; the host maps it through the same generic handler as every other tag (`errors.md` #6, #10).
   - The step has its own tests (credential → actor, each failure cause → `Unauthorized`), so use case tests can provide `CurrentActor` directly (`package.md` #7).

   ```ts
   // src/services/auth/auth.rules.ts
   export const toActor = (user: User): Actor | null => {
     if (user.globalRole === null) return { userId: user.id };
     if (!isGlobalRole(user.globalRole)) return null; // #7: unknown role fails
     return { userId: user.id, globalRole: user.globalRole };
   };

   // src/services/auth/auth.steps.ts
   export const resolveActor = Effect.fn("resolveActor")(function* (credential: string) {
     if (credential === "") return yield* new Unauthorized();

     const sessionRepo = yield* SessionRepo;
     const userRepo = yield* UserRepo;

     const session = yield* sessionRepo.findSessionByToken(credential);
     const now = yield* Clock.currentTimeMillis;
     if (!session || session.expiresAt.getTime() <= now) return yield* new Unauthorized();

     const user = yield* userRepo.findUserById(session.userId);
     if (!user || user.lockedAt) return yield* new Unauthorized();

     const actor = toActor(user);
     if (!actor) return yield* new Unauthorized();
     return actor;
   });

   // src/context/request-context.ts — exported; the one thing a host calls per request
   export const provideRequestContext =
     ({ credential, meta }: { credential: string; meta: RequestMeta }) =>
     <A, E, R>(self: Effect.Effect<A, E, R>) =>
       Effect.gen(function* () {
         const actor = yield* resolveActor(credential).pipe(Effect.catchTag("DatabaseError", Effect.die));
         return yield* self.pipe(
           Effect.provideService(CurrentActor, actor),
           Effect.provideService(CurrentRequest, meta),
         );
       });
   ```

   A JWT format is the same step with a verify in place of the session read, then the same liveness read: a signed token proves who issued it, not that the account is still live.

7. **The actor carries identity only; the organization a use case acts on is part of its input, and the actor's authority over it is read fresh by the service** (`services.md` #5).
   - A role is a property of a membership, not of a user, so no fixed actor shape can state it. Decisions read current data, never cached claims.
   - A present `globalRole` is one of a vocabulary the package defines (exported constants or a union type). `resolveActor` maps the live user's role into it, and a value the package does not recognize is a failed resolution, never an unrecognized pass.
8. **A use case that acts on behalf of someone reads `yield* CurrentActor`, so a host that forgets to provide it fails to compile.** An org-scoped use case whose requirements lack `CurrentActor` is a review failure.
9. **A use case run by the system (a cron job, a migration) takes no `CurrentActor`;** its requirements show that it runs unauthenticated, so it is a job and lives where `services.md` #14 puts it.
10. **Facts about the request a use case needs (request id, client IP, user agent) reach it as `CurrentRequest`, a `RequestMeta` the host decoded — never the raw request.**
    - The raw request would tie use cases to one host's framework, bring untyped header parsing into services (`services.md` #8), and let a use case read the credential itself, around `resolveActor`.
    - `RequestMeta` holds only decoded fields, each added when a use case needs it; a field a host cannot know is optional. A new transport fact is a new field, never a header passed through.
    - A use case that reads it states so in its requirements (`yield* CurrentRequest`). A job or script that runs such code provides its own (`{ requestId: jobRunId }`); a test provides it directly, as with `CurrentActor`.

    ```ts
    // src/context/current-request.ts
    export type RequestMeta = { readonly requestId: string; readonly ip?: string; readonly userAgent?: string };
    export class CurrentRequest extends Context.Service<CurrentRequest, RequestMeta>()("@app/context/CurrentRequest") {}
    ```

## Changing a shipped contract

Inputs, outputs, method names and error codes that callers already use change under `contracts.md`.
