import type { App, Env } from "@packages/core";
import { Effect } from "effect";
import type { Context } from "hono";

import type { ErrorCode, ErrorEnvelope, ValidationDetails } from "./contract.ts";
import { runOperation } from "./runtime.ts";

type ErrorStatus = 400 | 401 | 403 | 404 | 409 | 500;

/** The one way a route fails: the shared envelope, with a status. */
export const errorResponse = (
  c: Context,
  status: ErrorStatus,
  code: ErrorCode,
  message: string,
  details?: ValidationDetails,
) => {
  const body: ErrorEnvelope = { error: { code, message, ...(details && { details }) } };
  return c.json(body, status);
};

/** An error from `@packages/core` that a client may see. It says its own status and code. */
interface DomainError {
  readonly status: ErrorStatus;
  readonly code: ErrorCode;
  readonly message: string;
}

/** An error no client can fix. It reaches `onError`, which logs it and answers a plain 500. */
interface UnexpectedError {
  readonly _tag: "EffectDrizzleQueryError" | "SqlError";
}

/**
 * Runs an operation, and answers its success with `onSuccess` and its failure with the envelope.
 * An operation with an error that has no status, or a code missing from `ErrorCode`, does not compile.
 */
export const respond = async <A>(
  c: Context,
  operation: Effect.Effect<A, DomainError | UnexpectedError, App | Env>,
  onSuccess: (value: A) => Response | Promise<Response>,
) => {
  const result = await runOperation(
    operation.pipe(
      Effect.match({
        onSuccess: (value) => ({ ok: true as const, value }),
        onFailure: (error) => ({ ok: false as const, error }),
      }),
    ),
  );
  if (result.ok) return onSuccess(result.value);
  const { error } = result;
  if ("status" in error) return errorResponse(c, error.status, error.code, error.message);
  throw error;
};
