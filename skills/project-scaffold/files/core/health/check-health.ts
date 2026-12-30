import { sql } from "@packages/database";
import { Effect } from "effect";

import { App } from "../platform/app.ts";

/** Fails unless the database answers. */
export const checkHealth = Effect.fn("checkHealth")(function* () {
  const { db } = yield* App;
  yield* db.run(sql`select 1`);
});
