---
name: api-code-standards
description: Code standards for TypeScript backends built on Effect 4, Drizzle and a thin HTTP host such as Hono. Use when writing, reviewing or refactoring backend code, such as an operation, query, transaction, permission check, input schema, error or route.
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
  platform/                   config, the App service (database, settings), migrate
  shared/                     code two features need
api/src/                      routes, validate, error responses
```

1. An operation file reads top to bottom as the whole story: permission, rules, queries, result. A query stays in the operation until a second one needs it.
2. Create a file or folder when there is something to put in it.
3. Import another feature only through its `index.ts`. `platform/` and `shared/` import no feature.

## Names

4. A reader should know what a function does without opening it:

   | Name | Meaning |
   |---|---|
   | `createOrganization` | an operation; acts as the signed-in user, so takes no actor ID |
   | `require…` | checks a permission, or fails |
   | `get…` | returns the thing, or fails |
   | `find…` | may return undefined |
   | `list…` | returns many |
   | `is…` | yes or no |
   | `…Error` | creates an error; write one only when two places raise it |

5. Say which thing, when others will have it too: `requireOrganizationOwner`, not `requireOwner`.
6. Give types plain names: `export type NewOrganization = typeof NewOrganization.Type`, not `typeof X.Type` or `Parameters<…>` in signatures.

## Input

7. Describe input with an Effect Schema, with a message on each check. The route runs it (`Schema.toStandardSchemaV1` fits Hono's `sValidator`), and the operation takes the checked type. Hand-written checks and `unknown` parameters belong to neither.
8. Brand fields that have rules (`Schema.brand("Slug")`), so passing unchecked input does not compile.
9. Rules that need the database, such as a taken slug or the user's role, stay in the operation.
10. Check environment variables the same way: one schema, once, at startup. Report names, never values.

## Errors

11. Fail with `return yield* new SlugTaken(…)`. Each failure a client can act on is its own `Schema.TaggedError` with a literal `status` and `code`. Type the route helper so that an error without them does not compile.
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

## Tests

21. Test through HTTP with a real, disposable database: each error's status and code, and what was stored. For rule 18, send the same request several times at once.

## Example

```ts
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
  const { user } = yield* Principal; // the signed-in user, provided once per request
  const { db } = yield* App;

  return yield* db.transaction((tx) =>
    Effect.gen(function* () {
      const [organization] = yield* tx
        .insert(schema.organizations)
        .values({ name, slug })
        .onConflictDoNothing({ target: schema.organizations.slug })
        .returning();
      if (!organization) return yield* new SlugTaken({ message: "This slug is already in use." });
      yield* tx
        .insert(schema.organizationMemberships)
        .values({ organizationId: organization.id, userId: user.id, role: "owner" });
      return organization;
    }),
  );
});

// api/src/organizations.ts
app.post("/organizations", validate(NewOrganization), (c) =>
  respond(c, createOrganization(c.req.valid("json")), (organization) => c.json(organization, 201)),
);
```
