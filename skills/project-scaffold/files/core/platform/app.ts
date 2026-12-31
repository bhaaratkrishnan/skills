import { connectDatabase } from "@packages/database";
import type { Database } from "@packages/database";
import { Context, Effect, Layer } from "effect";

import { Env } from "./env.ts";

/** What every operation can use: the open database. Its settings are in `Env`. */
export class App extends Context.Service<App, { db: Database }>()("App") {}

/** Provides `App` and `Env`. */
export const AppLayer = Layer.effect(
  App,
  Effect.gen(function* () {
    return { db: yield* connectDatabase(yield* Env) };
  }),
).pipe(Layer.provideMerge(Env.layer));
