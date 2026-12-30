import { connectDatabase, migrateDatabase } from "@packages/database";
import { Effect } from "effect";

import { readEnv } from "./config.ts";

/** Applies the committed migrations that the database does not have yet. */
export const migrate = Effect.fn("migrate")(function* (migrationsFolder: string) {
  const env = yield* readEnv;
  const db = yield* connectDatabase(env);
  yield* migrateDatabase(db, migrationsFolder);
}, Effect.scoped);
