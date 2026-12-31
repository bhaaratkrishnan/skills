// Opens `file:` URLs through the native `libsql` package. A TanStack Start app must also list
// `libsql` in its own dependencies: that lets Nitro keep it out of the bundle, so Bun can embed it.
import { LibsqlClient } from "@effect/sql-libsql";
import { makeWithDefaults } from "drizzle-orm/effect-libsql";
import type {
  EffectLibsqlDatabase,
  EffectLibsqlQueryEffectHKT,
  EffectLibsqlRunResult,
} from "drizzle-orm/effect-libsql";
import { migrate } from "drizzle-orm/effect-libsql/migrator";
import type { SQLiteEffectTransaction } from "drizzle-orm/sqlite-core/effect";
import { Effect, Schema } from "effect";
import { layer as reactivityLayer } from "effect/reactivity/Reactivity";

/** The environment variables a connection needs. */
export const DatabaseEnv = Schema.Struct({
  DATABASE_URL: Schema.String,
  DATABASE_AUTH_TOKEN: Schema.optionalKey(Schema.RedactedFromValue(Schema.String)),
});

export type Database = EffectLibsqlDatabase;

export type Transaction = SQLiteEffectTransaction<
  EffectLibsqlQueryEffectHKT,
  EffectLibsqlRunResult
>;

/** Opens the database, and closes it with the scope. */
export const connectDatabase = (env: typeof DatabaseEnv.Type) =>
  Effect.gen(function* () {
    const client = yield* LibsqlClient.make({
      url: env.DATABASE_URL,
      authToken: env.DATABASE_AUTH_TOKEN,
    });
    return yield* makeWithDefaults().pipe(
      Effect.provideService(LibsqlClient.LibsqlClient, client),
    );
  }).pipe(Effect.provide(reactivityLayer));

export const migrateDatabase = (db: Database, migrationsFolder: string) =>
  migrate(db, { migrationsFolder });
