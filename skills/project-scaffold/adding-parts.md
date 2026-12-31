# Adding parts to an existing project

`scaffold.ts` is the reference for every part: read the function named below and do the same work by hand, fitted to the project. Its helpers copy from `files/`; copy from there too. Do not run it here, except `verify`.

1. **Inventory.** List `apps/*` and `packages/*`, read their `package.json` files and the root scripts, and run `bun check` for a baseline. Note anything already failing.
2. **Settle the request.** Take the part from the user's message. If it names none, show what is missing and ask which to add. Ask only the questions in `SKILL.md` step 1 that the part needs and the project does not already answer.
3. **Add the part and its missing prerequisites**, top to bottom. Prerequisites already present stay as they are.

   | Part | Function | Needs |
   | --- | --- | --- |
   | Workspaces, root scripts, formatter, linter | `createRoot` | none |
   | Strict lint in a project that has another | `createRoot`, `effectPlugin`, `lintEffect`; follow [Strict lint](#strict-lint) | root |
   | Database, common | `createPackages` | root |
   | Core | `createPackages` | database |
   | API | `createPackages` | core |
   | Server, its `.env.example` | `createServer` | API |
   | TanStack Router | `createWeb` | root |
   | TanStack Start, its `.env.example` | `createWeb`, and `addLibsqlToStart` with libSQL | API |
   | Root `AGENTS.md`, `CLAUDE.md` | `createAgentDocs` | none |
   | CI on pull requests | `createCi` | root |
   | Agent skills | `installSkills` | none |
   | `migrate` or another command in the compiled app | none, follow [`migrate-command.md`](migrate-command.md) | server or TanStack Start, database |

   Another package has the shape of `common`, under its own name. Quote `'@packages/<name>@workspace:*'` in `bun add`: zsh expands `*`.
4. **Fit it to the project:**
   - Follow the project's own names, scopes and formatter where they differ from this skill.
   - Name taken (`apps/web` exists): ask for another name. Port taken: use the next free one from 3001.
   - Hono routes still inside `apps/server`: move them to `packages/api` before adding TanStack Start, and tell the user. If that changes public URLs (the `/api` prefix), ask first.
   - Adding a server to a project whose root `dev` and `build` point at a web app: rename those to `dev:<name>` and `build:<name>`, then point `dev` and `build` at the server.
   - Adding a web app: add its `dev:<name>` and `build:<name>` scripts, and install `react-doctor` if the project has the standard agent skills.
   - Update the root `AGENTS.md` when it lists apps or packages.
   - Existing files get only the edits the new part needs.
5. **Verify.** Format only the files you added or edited. Everything that passed in the baseline still passes, and lint, `bun check` and the builds pass for the new part. While `/api` still answers `Hello Hono!`, `bun <skill folder>/scaffold.ts verify` covers all of it, including running the binaries. A server exits when a variable is missing, so set any that the project has added before running it.
6. **Commit** as `feat(<part>): ...`, staging only the paths you touched.

## Strict lint

`oxlint.config.ts` is Cloudflare's config with type-aware rules, and `lint:effect` runs `effect-tsgo`, the Effect team's checker, in each workspace that uses Effect. Oxlint does not notice an effect that is never yielded, so a project with Effect needs both.

1. Copy `files/oxlint.config.ts`, carry over the project's own rules and ignores, and delete the old config. Install what `createPackages` installs for it.
2. Make every workspace's tsconfig as strict as the root's, best by extending it. Where one lacks `noUncheckedIndexedAccess`, lint removes each `!` that the type check needs. A workspace that pins an older TypeScript stops `effect-tsgo`, so remove the pin.
3. Commit or set aside other work, then run `bunx oxlint --fix` and `bun run format`, and read the diff: a fix can change behaviour.
4. Fix the rest by hand. Where a rule is wrong for the project, turn it off in the config with its reason.
5. Done when lint, type check and tests pass, and `bun run lint` fails on a line `Effect.log("x");` added inside a function in `packages/core`. Remove the line again.

## Reasons behind the setup

- Every database template exports the same names (`DatabaseEnv`, `connectDatabase`, `migrateDatabase`, `Database`, `Transaction`), so `packages/core` is the same for all of them. The caller supplies the migrations folder.
- `effect` and its `@effect/sql-*` driver are released together. Update both in one `bun add`.
- `@effect/tsgo` is pinned: each release supports only certain TypeScript versions. Update the two together.
- `bun run lint` needs the types of `routeTree.gen.ts`, so `verify` runs it after the builds, and CI relies on the committed file.
- `drizzle.config.ts` points at the barrel `src/schema/index.ts`. Given the folder, drizzle-kit loads each table twice, reports duplicates and generates nothing.
- libSQL uses the default client, whose native package opens `file:` URLs; `/web` takes remote URLs only. A TanStack Start app also lists `libsql` itself, though nothing there imports it. Without that, Nitro bundles it, Bun cannot embed the native file, and the build passes but every page answers 500. A Bun server needs no such entry. `verify` opens a database file through `/api/health`, so it catches this.
- `/api` is set once, in `packages/api`, so URLs match on every host.
- `.env.example` sits in the app folder because Bun loads `.env` from the folder the script runs in; a root `.env` is ignored by `bun run dev`.
- The Start `build.ts` needs `aot: true`: without it the embedded client files return 404.
- `src/vite-env.d.ts` is there because the root `bun check` uses the root tsconfig, which has no DOM or Vite types. It also needs the generated `routeTree.gen.ts`, so commit that file.
