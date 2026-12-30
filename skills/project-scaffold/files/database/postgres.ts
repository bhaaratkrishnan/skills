import { PgClient } from "@effect/sql-pg";
import * as Drizzle from "drizzle-orm/effect-postgres";
import { migrate } from "drizzle-orm/effect-postgres/migrator";
import type { PgEffectTransaction } from "drizzle-orm/pg-core/effect";
import { Effect, Schema } from "effect";
import * as Reactivity from "effect/reactivity/Reactivity";

/** The environment variables a connection needs. */
export const DatabaseEnv = Schema.Struct({
  DATABASE_URL: Schema.RedactedFromValue(Schema.String),
});

export type Database = Drizzle.EffectPgDatabase;

export type Transaction = PgEffectTransaction<
  Drizzle.EffectPgQueryEffectHKT,
  Drizzle.EffectPgQueryResultHKT
>;

/** Opens a pool of connections, and closes it with the scope. */
export const connectDatabase = (env: typeof DatabaseEnv.Type) =>
  Effect.gen(function* () {
    const client = yield* PgClient.make({ url: env.DATABASE_URL });
    return yield* Drizzle.makeWithDefaults().pipe(Effect.provideService(PgClient.PgClient, client));
  }).pipe(Effect.provide(Reactivity.layer));

export const migrateDatabase = (db: Database, migrationsFolder: string) =>
  migrate(db, { migrationsFolder });
