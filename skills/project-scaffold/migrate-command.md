# A `migrate` command in the executable

Optional. Gives a compiled app its migrations, so a host needs one file and no Drizzle tooling:

```text
./server          → starts the server
./server migrate  → applies pending migrations, then exits
./server mgirate  → prints the usage, exits 1, never starts the server
```

Later one-off commands go in the same place. Start with at least one migration in `packages/database/drizzle`: the build embeds that folder.

## Both hosts

1. `bun add effect` in the app, and `'@packages/core@workspace:*'` if it is not there yet.
2. Embed the SQL in `build.ts`: add `"../../packages/database/drizzle"` to `compile.assets`.
3. Add `commands.ts`:

   ```ts
   import { existsSync } from "node:fs";
   import { dirname, join } from "node:path";

   import { getReason, migrate } from "@packages/core";
   import { Effect } from "effect";

   // Compiled, the folder is embedded; from source it is still in its package.
   const embedded = join(dirname(Bun.main), EMBEDDED);
   const migrationsFolder = existsSync(embedded)
     ? embedded
     : join(import.meta.dirname, SOURCE);

   const commands = new Map([
     ["migrate", migrate(migrationsFolder).pipe(Effect.as("The database is up to date."))],
   ]);

   /** Runs one command and resolves to the exit code. */
   export const runCommand = async (args: Array<string>) => {
     const [name = "", ...rest] = args;
     const command = rest.length === 0 ? commands.get(name) : undefined;
     if (!command) {
       console.error("Usage: server [migrate]\n\nWithout a command, starts the server.");
       return 1;
     }
     return Effect.runPromise(
       command.pipe(
         Effect.match({
           onSuccess: (message) => {
             console.log(message);
             return 0;
           },
           // The reason only: the whole error can hold the connection string.
           onFailure: (error) => {
             console.error(getReason(error));
             return 1;
           },
         }),
       ),
     );
   };
   ```

4. Run it before the environment check, as below for each host: `migrate` needs only the database variables.
5. Add the script `"migrate": "bun <file> migrate"`, where `<file>` is the one from step 4. `dev` applies no migrations, so developers run this after pulling new ones.

## TanStack Start: a Nitro plugin

Files sit beside `build.ts`. `EMBEDDED` is `"../drizzle"`, `SOURCE` is `"../../packages/database/drizzle"`.

`startup.ts`, registered in `vite.config.ts` with `nitro({ plugins: ["./startup.ts"], ... })`, already checks the environment. Run the command first:

```ts
// Nitro runs this before the server accepts requests, so a command exits without opening it.
// In development the arguments are Vite's.
if (!import.meta.dev) {
  const args = Bun.argv.slice(2);
  if (args.length > 0) {
    const { runCommand } = await import("./commands.ts");
    process.exit(await runCommand(args));
  }
  // The environment check stays here.
}

// Nitro expects a plugin function.
export default () => {};
```

`build.ts` keeps Nitro's `.output/server/index.mjs` as its entry point. A separate entry file that imports either the server or the commands also works, but the commands then skip Nitro and bring second copies of the libraries: 94 MB instead of 81 MB in one libSQL project.

## Bun server

Files sit in `src/`. `EMBEDDED` is `"drizzle"`, `SOURCE` is `"../../../packages/database/drizzle"`.

`src/index.ts`; Bun starts the server from the default export only after this file has run:

```ts
const args = Bun.argv.slice(2);

if (args.length > 0) {
  const { runCommand } = await import("./commands.ts");
  process.exit(await runCommand(args));
}

// The environment check stays here.

export { default } from "@packages/api";
```

## Why a command and not on every start

Several instances starting together would migrate at once, and some fail with `database is locked`. Applying migrations at startup is reasonable for an app that only ever runs one instance: in the Nitro plugin, await the migration before the default export, and exit nonzero if it fails.

## Check

Copy `dist/server` to an empty folder, so nothing comes from `node_modules`, and run it there: `migrate` on a new database, `migrate` again, a typo, then no command, with and without the variables. In a test that builds the app first, set `NODE_ENV=production`: `bun test` sets `test`, and every page of that build answers 500.
