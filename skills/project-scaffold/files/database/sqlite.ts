import { SqliteClient } from "@effect/sql-sqlite-bun";
import { makeWithDefaults } from "drizzle-orm/effect-sqlite-bun";
import type {
  EffectSQLiteBunDatabase,
  EffectSQLiteBunQueryEffectHKT,
  EffectSQLiteBunRunResult,
} from "drizzle-orm/effect-sqlite-bun";
import { migrate } from "drizzle-orm/effect-sqlite-bun/migrator";
import type { SQLiteEffectTransaction } from "drizzle-orm/sqlite-core/effect";
import { Effect, Schema } from "effect";
import { layer as reactivityLayer } from "effect/reactivity/Reactivity";

/** The environment variables a connection needs. */
export const DatabaseEnv = Schema.Struct({ DATABASE_PATH: Schema.String });

export type Database = EffectSQLiteBunDatabase;

export type Transaction = SQLiteEffectTransaction<
  EffectSQLiteBunQueryEffectHKT,
  EffectSQLiteBunRunResult
>;

/** Opens the database, and closes it with the scope. */
export const connectDatabase = (env: typeof DatabaseEnv.Type) =>
  Effect.gen(function* () {
    // SQLite ignores foreign keys unless each connection turns them on.
    const client = yield* SqliteClient.make({ filename: env.DATABASE_PATH, foreignKeys: true });
    return yield* makeWithDefaults().pipe(
      Effect.provideService(SqliteClient.SqliteClient, client),
    );
  }).pipe(Effect.provide(reactivityLayer));

export const migrateDatabase = (db: Database, migrationsFolder: string) =>
  migrate(db, { migrationsFolder });
