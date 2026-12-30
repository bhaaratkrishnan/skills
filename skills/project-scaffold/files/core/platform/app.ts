import { connectDatabase, type Database } from "@packages/database";
import { Context, Effect, Layer } from "effect";

import { readEnv } from "./config.ts";

/** What every operation can use. Add the settings that operations need. */
export class App extends Context.Service<App, { db: Database }>()("App") {}

export const AppLayer = Layer.effect(
  App,
  Effect.gen(function* () {
    const env = yield* readEnv;
    return { db: yield* connectDatabase(env) };
  }),
);
