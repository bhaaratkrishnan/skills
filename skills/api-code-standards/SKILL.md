---
name: api-code-standards
description: Code standards for self-contained TypeScript API packages built on Effect and Drizzle. Use when writing, reviewing or refactoring API code, adding a use case or service, deciding where a database read or write belongs (repo or query), deciding where a screen-shaped read per audience belongs (BFF), defining errors or input schemas, or running statements and transactions.
---

# API code standards

The API package holds every use case and stays independent of any HTTP framework; hosts call its services. Each topic below is a standalone reference. Read the topic for every layer the change touches. Done means lint and typecheck pass, and every new or changed function has been checked against every rule of those topics that the linter does not enforce (`package.md`, *Enforced by tooling*), not just the ones that looked relevant.

Every rule opens with a **bold one-line statement**; the text after it is the reasoning. Reading the bold lines of a topic is its checklist — read the reasoning when a rule's application is unclear.

Each rule lives in one topic; other topics point to it. Rules are numbered continuously within each topic. When reviewing, cite violations by topic and rule number (`services #7`) so the fix is traceable to the standard.

| Topic | Read when the change touches |
|---|---|
| [`package.md`](package.md) | The package boundary, its exports, layer composition, config, external adapters, hosts, tests or lint config |
| [`services.md`](services.md) | A use case, step, rule or job: file layout, orchestration, transactions, authorization, side effects; and the generator style (#15) every layer follows |
| [`bff.md`](bff.md) | A screen-shaped read per audience (BFF): composition, audience scoping, or a multi-step write that seems to belong to a screen |
| [`errors.md`](errors.md) | Domain errors, error codes, `DatabaseError` handling, or mapping errors at a host |
| [`schemas.md`](schemas.md) | Use case inputs and outputs, or the request context (`CurrentActor`, `CurrentRequest`, the `resolveActor` step, `provideRequestContext`) |
| [`contracts.md`](contracts.md) | Changing a shipped input, output, method name or error code |
| [`data-access.md`](data-access.md) | Database reads or writes: repos, queries, counts, method naming, pagination, or where a new one belongs |
| [`database.md`](database.md) | Running statements (`runQuery`, `runTransaction`), transactions, `DatabaseError`, or repo and query layer wiring |

## Versions

Examples are written against **Effect 4** (`effect@^4.1`): `Context.Service`, `Schema.TaggedError`, `Schema.check`, `Effect.catchCause`, `Layer.mock`. On Effect 3 several of these differ (`Context.Tag`, `Effect.catchAllCause`, `Schema.filter`); the rules stay the same, translate the API.

Layer directories below are the defaults (`src/services`, `src/repos`, `src/queries`, `src/errors`, `src/schemas`, `src/context`). A project that names them differently keeps its names; the rules stay the same.
