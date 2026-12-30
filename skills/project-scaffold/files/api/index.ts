import { checkHealth, getReason } from "@packages/core";
import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";

import { errorResponse, respond } from "./errors.ts";

const app = new Hono().basePath("/api");

app.get("/", (c) => {
  return c.text("Hello Hono!");
});

app.get("/health", (c) => respond(c, checkHealth(), () => c.json({ status: "ok" })));

app.notFound((c) => errorResponse(c, 404, "not_found", "There is nothing at this address."));

// Failures no client can fix. Details go to the log, never to the client.
app.onError((error, c) => {
  // Hono's validator throws this for a body that is not JSON.
  if (error instanceof HTTPException && error.status === 400) {
    return errorResponse(c, 400, "validation_failed", "The request is invalid.", { fields: {} });
  }
  // The message and the reason, not the whole object: a failed query's object can hold its values.
  console.error(error.cause ? `${error.message}\nReason: ${getReason(error)}` : error);
  return errorResponse(c, 500, "internal_error", "Something went wrong on the server.");
});

export default app;
