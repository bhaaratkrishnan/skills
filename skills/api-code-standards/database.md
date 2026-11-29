# Database: running statements with Effect

All database work goes through the `Database` Effect service. It owns the connection pool and releases it when its layer is torn down.

The service exposes two ways to run work:

- `runQuery(fn, tx?)` runs a single statement and returns `Effect<A, DatabaseError>`.
- `runTransaction(fn)` runs one or more statements atomically and returns `Effect<A, E | DatabaseError>`, where `E` is the callback's own error type.

## Rules

1. **Code gets its client by `yield* Database`; it never creates a pool or imports a `db` instance.**
2. **Every statement runs through `runQuery`, which takes the method's `tx` and hands the callback the one client to build from.** `runQuery` is the single place a driver failure becomes a `DatabaseError`, and with no `db` in the callback's scope, no part of a statement can run on a second connection. Drizzle builders are `PromiseLike`, so the callback returns the builder directly:

   ```ts
   // Database service
   runQuery: <A>(f: (client: DbClient) => PromiseLike<A>, tx?: DbTxType): Effect.Effect<A, DatabaseError> =>
     Effect.tryPromise({
       try: () => f(tx ?? db),
       catch: (cause) => new DatabaseError({ operation: "query", cause }),
     }),
   ```

   ```ts
   // a repo method
   findUserById: (id: string, tx?: DbTxType) =>
     runQuery((c) => c.select().from(usersTable).where(eq(usersTable.id, id)).limit(1), tx)
       .pipe(Effect.map(([user]) => user ?? null)),
   ```

3. **A transaction is only for statements that must succeed or fail together; they run in one `runTransaction`, and any failure inside it rolls the whole transaction back** — a query error, a typed domain error or a defect. The callback receives the transaction handle and returns an Effect:

   ```ts
   const { runTransaction } = yield* Database;

   return yield* runTransaction((tx) =>
     Effect.gen(function* () {
       const user = yield* userRepo.createUser({ data }, tx);
       yield* sessionRepo.createSession({ data: { ...session, userId: user.id } }, tx);
       return user;
     })
   );
   ```

4. **Every repo and query call inside the callback receives `tx`, reads included,** so each one runs on the transaction's connection and sees its uncommitted writes. A call without it runs on another pool connection, outside the transaction, and still compiles.
5. **Driver failures arrive as a typed `DatabaseError`, so database code has no `try/catch`.** The `operation` field says what failed:
   - `"query"`: a statement failed.
   - `"transaction"`: the transaction itself failed (begin or commit).

   It flows up through repos and queries unchanged; where it becomes a defect is `errors.md` #8.
6. **Repo and query services are provided through one repo layer and one query layer, both built on the same `Database` layer,** so the whole app shares a single pool. The app layer composes all of them.
