import { type App, AppLayer, type Env } from "@packages/core";
import { type Effect, ManagedRuntime } from "effect";

let runtime = ManagedRuntime.make(AppLayer);

/**
 * Runs an operation. The first one connects to the database. A runtime that failed to start stays
 * failed, so it is replaced, and the next request tries again.
 */
export const runOperation = async <A, E>(operation: Effect.Effect<A, E, App | Env>) => {
  const current = runtime;
  try {
    await current.context();
  } catch (error) {
    if (runtime === current) runtime = ManagedRuntime.make(AppLayer);
    throw error;
  }
  return current.runPromise(operation);
};
