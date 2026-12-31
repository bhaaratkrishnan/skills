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

One folder per feature, such as `organizations/`, plus `platform/` (`env.ts`, the `App` service, migrate) and `shared/` (code two features need). Each operation is one file named after what it does, such as `create-organization.ts`. Read the `api-code-standards` skill before writing or reviewing code in `packages/core` or `packages/api`.

## Database

- Operations query through `db` from `App`: `yield* db.select()...`, and `db.transaction((tx) => Effect.gen(...))`.
- One table per file, `src/schema/<name>.table.ts`, exported from `src/schema/index.ts`.
- After a schema change, run `bun run generate` in `packages/database` and commit the SQL in `drizzle/`. Migrations are applied in code by `migrateDatabase`; `drizzle-kit` only generates them.

## Environment variables

`Env` in `packages/core/src/platform/env.ts` checks all of them together before the server opens, and the server exits if any is missing or invalid. Operations read them with `yield* Env`, never from `process.env`. Each app lists its variables in its own `.env.example`; add new ones there and in `env.ts`. The real values go in `.env` in the same folder: Bun loads it from the app's folder, not the repo root. Compiled binaries load no `.env`, so the host sets the variables.

## Lint

`bun run lint` runs Oxlint, then `lint:effect` in each workspace that uses Effect, which finds mistakes such as an effect that is never yielded. Give a new workspace that uses Effect the same script, and a tsconfig that extends the root's, which holds the settings.

Fix a finding in the code first. When a rule is wrong for one line, disable it there and say why; when it is wrong for the project, turn it off in `oxlint.config.ts` with the reason.

## Before you finish

Run `bun run format`, `bun run lint`, `bun run typecheck` and `bun run test`. All must pass. CI runs them on every pull request, and builds the apps.
