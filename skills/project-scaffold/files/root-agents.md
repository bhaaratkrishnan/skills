# AGENTS.md

Bun monorepo: hosts in `apps/`, shared code in `packages/`. Use `bun` and `bunx` for everything.

## Where code goes

Dependencies flow one way: `apps/*` → `@packages/api` → `@packages/core` → `@packages/database`.

{{apps}}
- `packages/api`: Hono routes and middleware. Read `packages/api/AGENTS.md` before changing them.
- `packages/core`: business logic, written with Effect.
- `packages/database`: Drizzle schema, client factory and migrator.
- `packages/common`: utils any workspace can use.

Link workspaces with `"@packages/<name>": "workspace:*"`.

## Database

- The package exports factories. The app that needs a client creates it with `{{createClient}}` and passes the migrations folder to `{{migrateClient}}`.
- One table per file, `src/schema/<name>.table.ts`, exported from `src/schema/index.ts`.
- After a schema change, run `bun run generate` in `packages/database` and commit the SQL in `drizzle/`. Migrations are applied in code by `{{migrateClient}}`; `drizzle-kit` only generates them.

## Environment variables

Each app lists its variables in its own `.env.example`; add new ones there. The real values go in `.env` in the same folder: Bun loads it from the app's folder, not the repo root. Compiled binaries load no `.env`, so the host sets the variables.

## Before you finish

Run `bun run format`, `bun run lint` and `bun run typecheck`, plus `bun run test` if there are tests. All must pass.
