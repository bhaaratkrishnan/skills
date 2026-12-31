import { sValidator } from "@hono/standard-validator";
import { Schema } from "effect";

import type { ValidationDetails } from "./contract.ts";
import { errorResponse } from "./errors.ts";

/**
 * Checks the JSON body against a schema from `@packages/core`, or the IDs in the path with
 * `validate(Schema, "param")`. The route reads the checked input with `c.req.valid("json")` or
 * `c.req.valid("param")`; input that breaks a rule gets a 400 with messages per field.
 */
export const validate = <
  S extends Schema.ConstraintDecoder<unknown>,
  Target extends "json" | "param" = "json",
>(
  schema: S,
  target = "json" as Target,
) =>
  sValidator(target, Schema.toStandardSchemaV1(schema), (result, c) => {
    if (result.success) return;
    const details: ValidationDetails = { fields: {} };
    for (const { path = [], message } of result.error) {
      if (path.length > 0) (details.fields[path.join(".")] ??= []).push(message);
    }
    return errorResponse(c, 400, "validation_failed", "The request is invalid.", details);
  });
