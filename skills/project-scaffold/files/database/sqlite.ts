import { SqliteClient } from "@effect/sql-sqlite-bun";
import * as Drizzle from "drizzle-orm/effect-sqlite-bun";
import { migrate } from "drizzle-orm/effect-sqlite-bun/migrator";
import type { SQLiteEffectTransaction } from "drizzle-orm/sqlite-core/effect";
import { Effect, Schema } from "effect";
import * as Reactivity from "effect/reactivity/Reactivity";

/** The environment variables a connection needs. */
export const DatabaseEnv = Schema.Struct({ DATABASE_PATH: Schema.String });

export type Database = Drizzle.EffectSQLiteBunDatabase;

export type Transaction = SQLiteEffectTransaction<
  Drizzle.EffectSQLiteBunQueryEffectHKT,
  Drizzle.EffectSQLiteBunRunResult
>;

/** Opens the database, and closes it with the scope. */
export const connectDatabase = (env: typeof DatabaseEnv.Type) =>
  Effect.gen(function* () {
    // SQLite ignores foreign keys unless each connection turns them on.
    const client = yield* SqliteClient.make({ filename: env.DATABASE_PATH, foreignKeys: true });
    return yield* Drizzle.makeWithDefaults().pipe(
      Effect.provideService(SqliteClient.SqliteClient, client),
    );
  }).pipe(Effect.provide(Reactivity.layer));

export const migrateDatabase = (db: Database, migrationsFolder: string) =>
  migrate(db, { migrationsFolder });
