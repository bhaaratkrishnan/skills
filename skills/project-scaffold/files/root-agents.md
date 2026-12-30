# AGENTS.md

Bun monorepo: hosts in `apps/`, shared code in `packages/`. Use `bun` and `bunx` for everything.

## Where code goes

Dependencies flow one way: `apps/*` → `@packages/api` → `@packages/core` → `@packages/database`.

{{apps}}

- `packages/api`: Hono routes and middleware. Read `packages/api/AGENTS.md` before changing them.
- `packages/core`: business logic, written with Effect.
- `packages/database`: Drizzle schema, connection and migrator.
- `packages/common`: utils any workspace can use.

Link workspaces with `"@packages/<name>": "workspace:*"`.

## Inside `packages/core`

One folder per feature, such as `organizations/`, plus `platform/` (config, the `App` service) and `shared/` (code two features need). Each operation is one file named after what it does, such as `create-organization.ts`. Read the `api-code-standards` skill before writing or reviewing code in `packages/core` or `packages/api`.

## Database

- Operations query through `db` from `App`: `yield* db.select()...`, and `db.transaction((tx) => Effect.gen(...))`.
- One table per file, `src/schema/<name>.table.ts`, exported from `src/schema/index.ts`.
- After a schema change, run `bun run generate` in `packages/database` and commit the SQL in `drizzle/`. Migrations are applied in code by `migrateDatabase`; `drizzle-kit` only generates them.

## Environment variables

Each app lists its variables in its own `.env.example`, and `packages/core/src/platform/config.ts` checks them; add new ones in both. The real values go in `.env` in the same folder: Bun loads it from the app's folder, not the repo root. Compiled binaries load no `.env`, so the host sets the variables.

## Before you finish

Run `bun run format`, `bun run lint` and `bun run typecheck`, plus `bun run test` if there are tests. All must pass.
