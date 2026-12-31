---
name: project-scaffold
description: Bootstrap a new Bun monorepo (apps/ + packages/) with one script, or add a part to an existing one. Covers a database package on Drizzle's Effect driver (PostgreSQL, Bun SQLite, or libSQL/Turso), a common utils package, an Effect core package, a Hono app package with validation and error handling, strict type-aware lint with a checker for Effect code, a CI workflow for pull requests, the standard agent skills, and a choice of apps (Bun server, TanStack Router SPA, or TanStack Start with the API built in; server and Start each build to one AOT binary).
disable-model-invocation: true
---

# project-scaffold

Pick the mode from the folder:

- **New**: no `package.json`, `apps/` or `packages/`. Follow the steps below.
- **Add**: anything else, including requests like `/project-scaffold add tanstack start`. Follow [`adding-parts.md`](adding-parts.md).

## 1. Ask

Ask everything in one go, skipping what the user already answered.

1. **Which apps?**
   - **Server** (`server`): standalone Hono API on Bun.
   - **Server + TanStack Router** (`server+router`): the server, plus a client-only React SPA deployed separately.
   - **TanStack Start** (`start`): one SSR React app with the Hono API built in. No separate server.
   - **Server + TanStack Start** (`server+start`): both hosts share the same API package.
2. **Which database?**
   - **PostgreSQL** (`postgres`).
   - **SQLite, local file** (`sqlite`): Bun's built-in SQLite. For an app on one machine with a disk that persists.
   - **libSQL** (`libsql`): SQLite that can be a local file, Turso or a self-hosted libSQL server, chosen by `DATABASE_URL`.
3. **Web app name**, if there is a web app (default `web`).

## 2. Run the script

From the project folder, with `scaffold.ts` taken from this skill's folder and a timeout of 10 minutes:

```sh
bun <skill folder>/scaffold.ts --apps <apps> --db <db> --web <name>
```

It runs the current generators and `bun add`, writes our own files, installs the agent skills, then formats, lints, type-checks, builds, and runs each binary from an empty folder. Done when it exits 0 and prints `Every check passed.` If it says it kept an `AGENTS.md` or `CLAUDE.md`, do the merge it describes.

If it fails, the output names the step and the error:

- **A generator or library changed**: fix `scaffold.ts` or `files/` in this skill, so the next project works too, and tell the user what changed. Then start over: delete `package.json`, `bun.lock`, `tsconfig.json`, `.oxfmtrc.json`, `oxlint.config.ts`, `apps/` and `packages/`, which are all the script's own (it refuses to start when any of them exists), and rerun.
- **Lint failed in code a generator wrote**: the generator changed. Edit that code in `createServer` or `createWeb`, as with `main.tsx`, and start over as above.
- **Another check failed** (format, type check, build, run): fix the cause, then `bun <skill folder>/scaffold.ts verify`.
- **Only the agent skills failed**: rerun the failed commands listed in the output, and any that follow in `installSkills`.

## 3. Commit

Two commits, adding paths by name:

1. `chore: scaffold bun monorepo`: `package.json`, `bun.lock`, `tsconfig.json`, `.gitignore`, `.oxfmtrc.json`, `oxlint.config.ts`, `AGENTS.md`, `CLAUDE.md`, `.github`, `apps`, `packages`.
2. `chore(skills): install agent skills`: `.agents`, `.claude/skills`, `skills-lock.json`.

Then tell the user how to start: copy `.env.example` to `.env` in the app's folder, and `bun run dev`. Mention that the compiled app can also carry its migrations as `./server migrate`, and follow [`migrate-command.md`](migrate-command.md) if they want it.
