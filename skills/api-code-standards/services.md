# Services: use cases

A service is the only layer a host calls. Each method is one **use case**, named for what the caller wants done (`inviteUser`, `listOrganizations`, `expireStaleInvitations`), and it owns everything that use case needs: authorization, business rules, transactions, combining several reads, side effects and the domain errors it can fail with.

## Rules

1. **One folder per domain, `src/services/<domain>/`, with one file per use case; `index.ts` assembles them into the domain's service.**
   - A method is a use case, not a table operation, and every method on the service is one a host may call.
   - Code shared inside the package is never a service method. An effectful **step** (it needs repos, takes the caller's `tx`, keeps `DatabaseError` typed) goes in `<domain>.steps.ts`; a pure **rule** goes in `<domain>.rules.ts`. Neither is exported from the package.

   ```
   src/services/invitation/
     index.ts                      InvitationService: use cases (ApiLayer)
     jobs.ts                       InvitationJobs: jobs (JobsLayer, #14) — only when the domain has one
     invite-user.ts                use case
     accept-invitation.ts          use case
     expire-stale-invitations.ts   job
     invitation.steps.ts           shared effectful steps
     invitation.rules.ts           pure rules
   ```

2. **A use case reaches data through repos and queries, and other domains through their steps and rules — never through another service; it holds no Drizzle builder.**
   - Calling another use case re-runs its authorization, opens its own transaction (forbidden by #10) and turns its `DatabaseError` into a defect the caller can no longer react to. A step does none of these.
   - The one exception is #10's separate use case called after the commit.
3. **A use case that reads then writes based on what it read — or writes more than once — runs inside one `runTransaction`, and every repo and query call in it receives `tx`** (`database.md` #4).
4. **Side effects outside the database (mail, storage, queues) run after the commit and are tolerable: when one fails, log the cause and return the committed result.**
   - Running after the commit means a rollback never leaves a sent email behind.
   - Tolerable means the caller can recover (resend, regenerate), so a failed effect is never a 500 after the write succeeded.
   - The catch takes failures and defects, never interruption: `Effect.catchCauseIf` with `!Cause.hasInterruptsOnly(cause)`. A plain `catchCause` turns an interruption raised inside the effect into success.
   - An effect that must not be lost needs an outbox committed with the data; the package has none yet, so stop and raise it rather than building one inline.
5. **The service is the only authority for authorization: it reads membership and role fresh, from the actor's identity and the input's scope, at the moment of the decision.**
   - Never from cached claims, and never only from a host guard.
   - Host guards may reject early, but no request is correct because a guard allowed it and none is safe because one is missing.
   - The authorization travels with the use case, so every host — HTTP, worker or script — enforces the same rules. The credential-to-actor seam is `schemas.md` #6.
6. **A `find*` result the use case requires becomes a domain error here:** a `null` becomes `OrganizationNotFound`, never a `null` returned to the host.
7. **Each method is written with `Effect.fn("<Service>.<method>")` and ends with the `DatabaseError` catch (`errors.md` #8).** The name becomes its tracing span.
8. **Inputs are already-decoded schema types; the service validates business rules, not shapes.** Outputs are rows, query results or schema types.
9. **The service's shape is inferred from `make`, as for repos and queries; write no separate interface.**
10. **A use case that spans domains lives in the service that owns its root — the record whose existence is the point of the use case — and runs one transaction there.**
    - The root service may call any domain's repo inside its transaction.
    - Other domains contribute through their steps and rules (#1), never a copy pasted into the caller. An invariant expressed in more than one file has been copied: move it to the domain it is about.
    - Never nest a `runTransaction` inside another. A cross-domain write that need not be atomic is a separate use case called after the commit.
    - Name the use case file for what it does, in the folder of the domain that owns its root, not the tables it touches.
11. **A use case reads time through Effect's `Clock`, never `new Date()`, and never decides anything from `createdAt`/`updatedAt`.**
    - `Clock` lets expiry and staleness logic run on injected time in tests and real time in production.
    - `createdAt`/`updatedAt` are the database's record of history — audit and display data.
    - A decision that needs a time compares `Clock` against a value the application itself wrote (an `expiresAt` set from `Clock`, a deadline in the input).
12. **An invariant that must hold under concurrency is enforced by the database, not by the transaction.**
    - A transaction makes a write atomic; it does not make it correct. A check-then-act invariant — count the members, then insert — breaks under two concurrent requests running the same check.
    - Pick the mechanism at the invariant: a unique or check constraint, a conditional write (`UPDATE ... WHERE seats > used`), a row lock (a `find*ForUpdate` read, `data-access.md` #19), or a serializable transaction. The choice is part of the use case's design, not an accident of what Drizzle emitted.
    - An invariant with none of these is advisory: its author has decided it may be violated.
13. **In a scoped use case, every read and write carries the input's scope into the statement.**
    - Either the repo or query method takes the scope as a parameter and filters by it (`WHERE attempt_id = ? AND organization_id = ?`), or a row fetched by a global id is verified against the scope before use.
    - A scoped use case calling an unscoped method is a review failure: an authorization check that passes while the fetch ignores the scope is a cross-tenant leak.
14. **A use case that runs without `CurrentActor` is a job: it goes on the domain's `<Domain>Jobs` service in `jobs.ts`, created the first time the domain needs one, and only `JobsLayer` provides it** (`package.md` #4).
    - An actor use case fails closed: a host that forgets the credential does not compile (`schemas.md` #8). A job requires nothing, so on an HTTP runtime it would compile and run for anyone. Keeping it out of `ApiLayer` makes that call a type error.
    - A route that must run a job does it on purpose: a cron endpoint authenticated by its own secret, whose host provides `JobsLayer`; or an actor use case (an admin's "run now") that checks the actor and calls the job's steps.
    - A method in `index.ts` whose requirements lack `CurrentActor` is a review failure.
15. **Sequential Effect code is written as a generator — `Effect.fn` for a method, `Effect.gen` for everything else — never as a `pipe` chain of `flatMap`, `andThen` or `map`.** This holds in every layer: use cases, steps, jobs, repos, queries, `Auth` and the context helpers.
    - A generator reads top to bottom like the code it replaces, keeps every intermediate value in scope, and puts each failure on the line that causes it (`return yield* new X()`).
    - `.pipe` stays for applying combinators to a finished effect: `catchTag`, `catchCauseIf`, `provideService`, `timeout`, `retry`, `withSpan`, and the second argument of `Effect.fn`. A combinator that takes a callback with more than one effectful step writes that callback as a generator too.
    - A `flatMap` or `andThen` chain is a review failure: rewrite it as a generator.

## Example

```ts
// src/services/invitation/invite-user.ts
export const makeInviteUser = Effect.gen(function* () {
  const { runTransaction } = yield* Database;
  const organizationRepo = yield* OrganizationRepo;
  const memberRepo = yield* OrganizationMemberRepo;
  const invitationRepo = yield* InvitationRepo;
  const mailer = yield* Mailer;

  return Effect.fn("InvitationService.inviteUser")(
    function* (input: InviteUserInput) {
      const actor = yield* CurrentActor;

      const invitation = yield* runTransaction((tx) =>
        Effect.gen(function* () {
          // The row lock serializes concurrent invites to this org, so the seat count below cannot race.
          const organization = yield* organizationRepo.findOrganizationByIdForUpdate(input.organizationId, tx);
          if (!organization) return yield* new OrganizationNotFound({ organizationId: input.organizationId });

          yield* requireOrganizationAdmin({ organizationId: organization.id, action: "inviteUser" }, tx); // a step (#1)

          const members = yield* memberRepo.countOrganizationMembersByOrganizationId(
            { organizationId: organization.id },
            tx,
          );
          if (members >= organization.seats) return yield* new SeatLimitReached({ seats: organization.seats });

          return yield* invitationRepo.createInvitation(
            { data: { email: input.email, organizationId: organization.id, invitedByUserId: actor.userId } },
            tx,
          );
        }),
      );

      // Tolerable (#4): the invitation is committed; a failed send is logged, not returned.
      yield* mailer.sendInvitation(invitation).pipe(
        Effect.catchCauseIf(
          (cause) => !Cause.hasInterruptsOnly(cause), // interruption propagates; failures and defects are logged
          (cause) => Effect.logError("Failed to send invitation email", cause),
        ),
      );
      return invitation;
    },
    Effect.catchTag("DatabaseError", Effect.die),
  );
});
```

```ts
// src/services/organization-member/organization-member.steps.ts
export const requireOrganizationAdmin = Effect.fn("requireOrganizationAdmin")(
  function* ({ organizationId, action }: { organizationId: string; action: string }, tx: DbTxType) {
    const actor = yield* CurrentActor;
    const memberRepo = yield* OrganizationMemberRepo;
    const membership = yield* memberRepo.findOrganizationMemberByUserAndOrganizationId(
      { userId: actor.userId, organizationId },
      tx,
    );
    if (membership?.role !== "admin") return yield* new Forbidden({ action });
  },
);
```

```ts
// src/services/invitation/index.ts
export class InvitationService extends Context.Service<InvitationService>()("@app/services/InvitationService", {
  make: Effect.gen(function* () {
    return {
      inviteUser: yield* makeInviteUser,
      acceptInvitation: yield* makeAcceptInvitation,
    };
  }),
}) {
  static readonly layer = Layer.effect(InvitationService, InvitationService.make);
}
```

```ts
// src/services/invitation/jobs.ts
export class InvitationJobs extends Context.Service<InvitationJobs>()("@app/services/InvitationJobs", {
  make: Effect.gen(function* () {
    return { expireStaleInvitations: yield* makeExpireStaleInvitations };
  }),
}) {
  static readonly layer = Layer.effect(InvitationJobs, InvitationJobs.make);
}
```

The inferred type of `inviteUser` is the use case's contract: `(input: InviteUserInput) => Effect<Invitation, OrganizationNotFound | Forbidden | SeatLimitReached, CurrentActor>`. It names every failure a host must handle and the context it must provide.

## Paged lists

A paged list use case runs the list method and its count (`data-access.md` #20) and returns `{ items, total }`.
