import { sValidator } from "@hono/standard-validator";
import { Schema } from "effect";

import type { ValidationDetails } from "./contract.ts";
import { errorResponse } from "./errors.ts";

const validator =
  <Target extends "json" | "param">(target: Target) =>
  <S extends Schema.ConstraintDecoder<unknown>>(schema: S) =>
    sValidator(target, Schema.toStandardSchemaV1(schema), (result, c) => {
      if (result.success) {
        return;
      }
      const details: ValidationDetails = { fields: {} };
      for (const { path = [], message } of result.error) {
        if (path.length > 0) {
          const name = path.map((part) => String(typeof part === "object" ? part.key : part));
          (details.fields[name.join(".")] ??= []).push(message);
        }
      }
      return errorResponse(c, 400, "validation_failed", "The request is invalid.", details);
    });

/**
 * Checks the JSON body against a schema from `@packages/core`. The route reads the checked input
 * with `c.req.valid("json")`; a body that breaks a rule gets a 400 with messages per field.
 */
export const validate = validator("json");

/** `validate` for the IDs in the path, which the route reads with `c.req.valid("param")`. */
export const validateParams = validator("param");
