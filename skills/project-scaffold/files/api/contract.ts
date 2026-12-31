// What clients may import, as `@packages/api/contract`. Browser-safe: no Hono, no Effect.

/** Stable machine-readable error codes. Add to this list; never rename a code. */
export type ErrorCode = "validation_failed" | "not_found" | "internal_error";

/** The body of every failed response. */
export interface ErrorEnvelope {
  error: { code: ErrorCode; message: string; details?: ValidationDetails };
}

/** `details` of a `validation_failed` error: messages per request field. */
export interface ValidationDetails {
  fields: Record<string, Array<string>>;
}
