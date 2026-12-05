# Database: statements, repos and queries

All database work goes through the `Database` Effect service. It owns the connection pool and exposes two ways to run work:

- `runQuery(fn, tx?)` runs one statement and returns `Effect<A, DatabaseError>`.
- `runTransaction(fn)` runs statements atomically and returns `Effect<A, E | DatabaseError>`.

## Running statements

1. **Code gets its client by `yield* Database`. It never creates a pool or imports a `db` instance.**
2. **Every statement runs through `runQuery`, which takes the method's `tx` and hands the callback the one client to build from.**
   - It is the single place a driver failure becomes a `DatabaseError`.
   - With no `db` in scope, no part of a statement can run on a second connection.

   ```ts
   findUserById: (id: string, tx?: DbTxType) =>
     runQuery((c) => c.select().from(usersTable).where(eq(usersTable.id, id)).limit(1), tx)
       .pipe(Effect.map(([user]) => user ?? null)),
   ```

3. **Statements that must succeed or fail together run in one `runTransaction`. Any failure inside it rolls the whole transaction back:** a query error, a domain error or a defect.

   ```ts
   return yield* runTransaction((tx) =>
     Effect.gen(function* () {
       const user = yield* userRepo.createUser({ data }, tx);
       yield* sessionRepo.createSession({ data: { ...session, userId: user.id } }, tx);
       return user;
     }),
   );
   ```

4. **Every repo and query call inside a transaction receives `tx`, reads included.**
   - A call without it runs on another pool connection, outside the transaction, and still compiles.
   - Never nest a `runTransaction` inside another.
5. **Driver failures arrive as a typed `DatabaseError`, so database code has no `try/catch`.** It flows up unchanged and becomes a defect at the service boundary (`SKILL #3`).

## Where a function goes

Run this for every new data-access function.

6. **Writes (insert, update, delete) go in the repo of the table being written.**
   - A write across several tables is a use case calling each repo inside one transaction.
7. **Reads returning plain rows of one table, or a count or existence check of them, go in that table's repo, however complex the filter.**
   - A join used only to filter decides nothing.
8. **Every other read goes in `src/queries/<root>.query.ts`. Find the root by asking "one row per what?"**
   - The filter, the joins and any nested data never decide the file.

| Read | File | Why |
|---|---|---|
| Full `User` rows of one org, joined on membership to filter | `user.repo.ts` | Plain rows of one table (#7) |
| Count of an org's members | `organization-member.repo.ts` | Count of the table's own rows (#7) |
| Users with their membership `role` | `user.query.ts` | One row per user, with extra columns (#8) |
| Members of an org, each with user email | `organization-member.query.ts` | One row per membership (#8) |
| An org with its members nested | `organization.query.ts` | One row per org (#8) |
| Admin dashboard totals | `services/bff/admin.bff.ts` calling repo and query methods | A screen never names a query file (`SKILL #12`) |

## Repos and queries

9. **A repo owns exactly one table and exports its row type:** `export type User = typeof usersTable.$inferSelect`.
   - Every method returns that row type (`User`, `User | null`, `User[]`), a `number`, a `boolean`, or nothing.
   - Every write to the table goes through its repo.
10. **A query is read-only and runs one statement per method. Its result type is inferred from the statement, never restated from the schema.**
    - Combining several statements belongs in a service.
11. **Every method takes an optional `tx` as its last parameter and passes it to `runQuery`. Each repo and query is an Effect service whose shape is inferred from `make`.**

    ```ts
    const make = Effect.gen(function* () {
      const { runQuery } = yield* Database;
      return {
        findUserById: (id: string, tx?: DbTxType): Effect.Effect<User | null, DatabaseError> =>
          runQuery((c) => c.select().from(usersTable).where(eq(usersTable.id, id)).limit(1), tx)
            .pipe(Effect.map(([user]) => user ?? null)),
      };
    });

    export class UserRepo extends Context.Service<UserRepo>()("@app/repos/UserRepo", { make }) {
      static readonly layer = Layer.effect(UserRepo, UserRepo.make);
    }
    ```

12. **Names are `find<X>By<Filter>`, `count<X>By<Filter>`, `exists<X>By<Filter>`, `create<X>`, `update<X>By<Filter>` and `delete<X>By<Filter>`.**
    - `By<Filter>` names only the required keys. Optional filters go in the params object: `findUsersByOrganizationId({ organizationId, role? })`.
    - A missing match is data, not a failure: one result returns `null`, many return `[]`.
    - Writes take `{ data }`. `create<X>` returns the row with `.returning()`.
13. **A read that takes a row lock is `find<X>ForUpdate`, runs `SELECT … FOR UPDATE`, and takes a required `tx`.**
    - A lock outside a transaction is released when the statement ends, so the signature makes misuse impossible.
14. **`createdAt` and `updatedAt` are set inside the statement, and soft-deleted rows are excluded by default.** A method that breaks either default says so in its name (`findUsersIncludingDeactivated`).
15. **A use case that needs records for many ids calls one `find<X>ByIds(ids)` method (`WHERE id IN (…)`), never a loop of single reads.**

## Pagination

16. **A paged list is a list method (`LIMIT`/`OFFSET`) plus its `count` method in the same file, both building their `WHERE` from one private filter function.**
    - Order by a column plus `id` as a tiebreaker, so pages are deterministic.
    - `limit` has a default and a maximum. A request above the maximum is a decode failure.
    - The service runs both and returns `{ items, total }`.

    ```ts
    // src/repos/organization-member.repo.ts
    const where = (f: MemberFilter) =>
      and(eq(membersTable.organizationId, f.organizationId), f.role ? eq(membersTable.role, f.role) : undefined);

    findOrganizationMembersByOrganizationId: (f: MemberFilter & Page, tx?: DbTxType) =>
      runQuery((c) => c.select().from(membersTable).where(where(f))
        .orderBy(membersTable.createdAt, membersTable.id).limit(f.limit).offset(f.offset), tx),

    countOrganizationMembersByOrganizationId: (f: MemberFilter, tx?: DbTxType) =>
      runQuery((c) => c.select({ n: count() }).from(membersTable).where(where(f)), tx)
        .pipe(Effect.map(([row]) => row.n)),
    ```
