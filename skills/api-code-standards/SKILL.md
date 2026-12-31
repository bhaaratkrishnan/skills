---
name: api-code-standards
description: Code standards for TypeScript backends built on Effect 4, Drizzle and a thin HTTP host such as Hono. Use when writing, reviewing or refactoring backend code, such as an operation, query, transaction, permission check, input schema, environment variable, error or route, or when naming things in it.
---

# API code standards

Business logic lives in a core package as **operations**: one function per thing a user can do. The HTTP layer only checks input, runs an operation and sends the result. Write the obvious code; these rules cover what is easy to get wrong. When reviewing, cite them by number.

A project already organised another way keeps its layout; the other rules still apply.

## Layout

```
core/src/
  organizations/              one folder per feature
    create-organization.ts    one file per operation
    input.ts                  schemas
    errors.ts                 the feature's errors
    queries.ts                queries two operations share
    permissions.ts            checks two operations share
    index.ts                  what others may import
  platform/                   env, the App service (database), startup, migrate
  shared/                     code two features need
api/src/                      routes, validate, error responses
```

1. An operation file reads top to bottom as the whole story: permission, rules, queries, result. A query stays in the operation until a second one needs it; then it moves to the feature's `queries.ts`, or to `permissions.ts` if it checks a permission. These files are the only shared query layer: there are no repositories.
2. Create a file or folder when there is something to put in it.
3. Import another feature only through its `index.ts`. A query that another feature needs stays with the feature that owns the data, which exports it there. `platform/` and `shared/` import no feature.

## Words

Use these words in names, comments and docs. Words for the product itself, such as Organization, belong in the project's `GLOSSARY.md`.

| Word | Meaning | Instead of |
|---|---|---|
| operation | one thing a user can do, in one file | use case, service |
| current user | who is making this request | principal, acting user, caller |
| target user | the user an operation changes, when that is someone else | a bare `userId` |
| actor | who made a past change, as stored in history | |
| log in | check the password and start a session | sign in |
| authenticate | find whose session a request carries | |
| session | one login, until it expires or is ended | |
| token | the secret string that proves a session; the database holds only its hash | |
| role | what someone is: owner, admin, member | |
| permission | whether a role allows an operation | |
| input | data a schema has checked | payload, body |

Ada disables Bob: Ada is the current user and Bob the target user. When Carol reads the history next week, Carol is the current user and Ada the actor.

In code, `const { user: currentUser } = yield* CurrentUser` and a `targetUserId` parameter. `CurrentUser` is always a person. A machine credential gets its own service, so an operation meant for people does not compile when a machine runs it.

## Names

4. A reader should know what a function does without opening it:

   | Name | Meaning |
   |---|---|
   | `createOrganization` | an operation; acts as the current user, so takes no ID for them |
   | `require…` | checks a permission, or fails |
   | `get…` | returns the thing, or fails |
   | `find…` | may return undefined |
   | `list…` | returns many |
   | `is…` | yes or no |
   | `…Error` | creates an error; write one only when two places raise it |

5. Say which thing, when others will have it too: `requireOrganizationOwner`, not `requireOwner`.
6. Give types plain names: `export type NewOrganization = typeof NewOrganization.Type`, not `typeof X.Type` or `Parameters<…>` in signatures.

## Input

7. Describe input with an Effect Schema, with a message on each check. The route runs it (`Schema.toStandardSchemaV1` fits Hono's `sValidator`), and the operation takes the checked type. IDs in the path are input too, checked the same way. Hand-written checks and `unknown` parameters belong to neither. Clients get the request type from the same schema, `typeof NewOrganization.Encoded`, through `import type` so that no Effect code reaches the browser.
8. Brand fields that have rules (`Schema.brand("Slug")`), and every ID (`UserId`, `OrganizationId`), so that unchecked input, or one kind of ID in place of another, does not compile.
9. Rules that need the database, such as a taken slug or the user's role, stay in the operation.
10. Check environment variables the same way: one schema, once, at startup, decoded with `errors: "all"` so that every problem shows together. Report names, never values. Keep the result in an `Env` service: operations read `yield* Env`, routes read it from the request context, and only `env.ts` touches `process.env`. Type secrets as `Redacted`. A command that needs fewer variables, such as `migrate`, checks only those.

## Errors

11. Fail with `return yield* new SlugTaken(…)`. Each failure a client can act on is its own `Schema.TaggedError` with a literal `status` and `code`. Type the route helper so that an error without them does not compile, and answer every route through it: an operation run any other way skips that check.
12. Let database errors flow through the operation's type. The HTTP layer logs the message and the innermost reason, and answers a plain 500. Log neither the whole error object nor query parameters: they can hold secrets.
13. Something hidden from a user fails exactly like something that does not exist.

## Database

14. Use Drizzle's Effect driver (`drizzle-orm/effect-*`): `yield* db.select()…`, `db.transaction((tx) => Effect.gen(…))`. A failure inside rolls everything back.
15. Inside a transaction every query uses `tx`, reads included. One on `db` still compiles, but runs outside it. A helper that both can call takes `db: Database | Transaction`.
16. Check a permission in the same transaction as the write it allows.
17. In data that belongs to a tenant, every query filters by the tenant ID, even after a permission check.
18. **Reading, then writing based on it, is safe on SQLite and libSQL only**: their write transactions run one at a time. On PostgreSQL two requests can both pass the check, so make the database decide:
    - Unique value: insert with `.onConflictDoNothing()` and `.returning()`; no row back means it is taken. This works on every database, so prefer it.
    - Anything else, such as "at least one owner remains" or a seat limit: first lock one row that all competing requests share, with `.for("update")`.
19. Send mail and call other systems after the commit. Log their failure; the operation has already succeeded.
20. A paged list orders by a column plus `id`, and caps the page size in its input schema.
21. List the columns you select from a table that holds a secret, such as a password hash, and share that list (`publicUserColumns`). The secret then stays in the one operation that checks it.

## Tests

22. Test through HTTP with a real, disposable database: each error's status and code, and what was stored. For rule 18, send the same request several times at once.
23. A form that checks input itself, with a library such as Valibot, takes its limits and patterns from the file the server's schema uses, and a test runs both on the same inputs and compares the results, messages included.

## Checks

24. Lint with type-aware rules, and with `effect-tsgo` (`@effect/tsgo`), the Effect team's checker; run both in CI. An effect that is never yielded compiles and does nothing, so a forgotten `yield*` on a permission check lets everyone through. Only the Effect checker sees it. A promise nobody awaits fails as quietly, and the type-aware rules catch it.
25. Narrow a value (`in`, `typeof`, a schema) instead of casting it. Where a library gives `any`, write the type at that line: a route helper takes `Context<Env>`, since `c.get()` on a bare `Context` is `any`.
26. Answer a finding by fixing the code. Where a rule is wrong, turn it off as narrowly as it is wrong, one line or the whole project, with the reason beside it.

## Example

```ts
// core/src/platform/env.ts
export class Env extends Context.Service<Env, typeof EnvSchema.Type>()("Env", {
  make: Schema.decodeUnknownEffect(EnvSchema, { errors: "all" })(process.env),
}) {
  static readonly layer = Layer.effect(Env, Env.make);
}

// core/src/organizations/errors.ts
export class SlugTaken extends Schema.TaggedError<SlugTaken>()("SlugTaken", {
  message: Schema.String,
}) {
  readonly status = 409;
  readonly code = "slug_taken";
}

// core/src/organizations/input.ts
const Slug = Schema.String.check(
  Schema.isPattern(/^[a-z0-9-]+$/, { message: "Use lowercase letters, digits and hyphens." }),
).pipe(Schema.brand("Slug"));

export const NewOrganization = Schema.Struct({ name: Schema.NonEmptyString, slug: Slug });
export type NewOrganization = typeof NewOrganization.Type;

// core/src/organizations/create-organization.ts
export const createOrganization = Effect.fn("createOrganization")(function* ({
  name,
  slug,
}: NewOrganization) {
  const { user: currentUser } = yield* CurrentUser; // provided once per request
  const { db } = yield* App;

  return yield* db.transaction((tx) =>
    Effect.gen(function* () {
      const [organization] = yield* tx
        .insert(schema.organizations)
        .values({ name, slug })
        .onConflictDoNothing({ target: schema.organizations.slug })
        .returning();
      if (!organization) {
        return yield* new SlugTaken({ message: "This slug is already in use." });
      }
      yield* tx
        .insert(schema.organizationMemberships)
        .values({ organizationId: organization.id, userId: currentUser.id, role: "owner" });
      return organization;
    }),
  );
});

// api/src/organizations.ts
app.post("/organizations", validate(NewOrganization), (c) =>
  respond(c, createOrganization(c.req.valid("json")), (organization) => c.json(organization, 201)),
);
```
