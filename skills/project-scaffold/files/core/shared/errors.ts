import { Cause } from "effect";

/** The innermost message that says something: the database driver wraps the useful one. */
export const getReason = (error: unknown): string => {
  if (Cause.isCause(error)) {
    return getReason(Cause.squash(error));
  }
  if (!(error instanceof Error)) {
    return String(error);
  }
  if (error instanceof AggregateError) {
    return error.errors.map(getReason).join(", ");
  }
  const reason = error.cause ? getReason(error.cause) : "";
  return reason || error.message;
};
