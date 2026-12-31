import { connectDatabase, migrateDatabase } from "@packages/database";
import { Effect } from "effect";

import { databaseEnv } from "./env.ts";

/** Applies the committed migrations that the database does not have yet. */
export const migrate = Effect.fn("migrate")(function* (migrationsFolder: string) {
  const db = yield* connectDatabase(yield* databaseEnv);
  yield* migrateDatabase(db, migrationsFolder);
}, Effect.scoped);
