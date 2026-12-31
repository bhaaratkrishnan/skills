# AGENTS.md

The standalone Bun host for `@packages/api`. `src/index.ts` checks the environment variables, then re-exports the Hono app, and Bun serves it. Routes and middleware go in `packages/api`; only hosting concerns belong here.

## Run

- `bun install`
- `bun run dev` starts the server on http://localhost:3000/api with hot reload. It is for humans; do not start it to check your work.

## Build

`bun run build` runs `build.ts`, which compiles the server ahead of time into one executable, `dist/server`. The target machine needs no Bun install. https://bun.com/docs/compiler/aot

```sh
bun run build
PORT=3000 ./dist/server
```

Compiling is optional: `bun src/index.ts` runs the server from source.

- AOT is experimental and builds for the host platform only. To cross-compile, use a regular executable: `bun build --compile --target=bun-linux-x64 ./src/index.ts --outfile dist/server`. Targets: `bun-{linux,windows,darwin}-{x64,arm64}`, plus `-musl` for Alpine. That executable leaves out the native file libSQL needs, so with libSQL build with AOT on the target platform.
- Type errors fail the build, so `bun check` passes first.
- `.env` and `bunfig.toml` are not loaded at runtime; pass environment variables from the host.
- Linux binaries need glibc (`libc.so.6`); use a musl target for Alpine, and a base image (not `FROM scratch`).
