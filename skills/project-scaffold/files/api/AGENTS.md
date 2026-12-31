# AGENTS.md

The [Hono](https://hono.dev) app. `src/index.ts` default-exports it and nothing here starts a server: hosts (`apps/server`, or a TanStack Start app) import it and serve it. Every route sits under `/api` (`basePath`), so URLs are the same on every host: `app.get("/users")` is `/api/users`. Business logic lives in `@packages/core`.

A route checks its body with `validate(Schema)`, and IDs in its path with `validate(Schema, "param")`, and runs one operation with `respond`. Clients may import only `@packages/api/contract`, which holds the error codes: add a new error's `code` there.

## Hono CLI

Run `bunx hono --help` first, and use the CLI instead of a dev server.

## Docs

Fetch https://hono.dev/llms.txt to find the page, then fetch it with the `Accept: text/markdown` header, for example `curl -H "Accept: text/markdown" https://hono.dev/docs/guides/best-practices`.
