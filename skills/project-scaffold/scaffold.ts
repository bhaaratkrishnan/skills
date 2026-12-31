#!/usr/bin/env bun
/**
 * Creates the standard monorepo in the current folder.
 *
 *   bun scaffold.ts --apps <server|server+router|start|server+start> --db <postgres|sqlite|libsql> [--web <name>] [--no-skills]
 *   bun scaffold.ts verify
 *
 * Generators and `bun add` supply everything third-party, so versions are always current.
 * `files/` holds only what no generator can write. Generated files are edited, never replaced,
 * and an edit that no longer fits stops the run.
 */
import { appendFile, cp, mkdir, mkdtemp, readdir, rename, rm } from "node:fs/promises";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { parseArgs } from "node:util";

type Json = Record<string, any>;

const root = process.cwd();
const files = join(import.meta.dir, "files");
const bun = process.execPath;
const COMMAND_TIMEOUT = 5 * 60_000;

const DATABASES = {
  postgres: {
    dialect: "postgresql",
    deps: ["drizzle-orm@rc", "effect@latest", "@effect/sql-pg@latest"],
    env: (project: string) =>
      `DATABASE_URL=postgres://postgres:postgres@localhost:5432/${project}\n`,
    gitignore: [],
  },
  sqlite: {
    dialect: "sqlite",
    deps: ["drizzle-orm@rc", "effect@latest", "@effect/sql-sqlite-bun@latest"],
    env: () =>
      "# Relative to the working directory; the folder must exist. Containers need a volume there.\nDATABASE_PATH=./app.db\n",
    gitignore: ["*.db", "*.db-shm", "*.db-wal"],
  },
  libsql: {
    dialect: "turso",
    deps: ["drizzle-orm@rc", "effect@latest", "@effect/sql-libsql@latest", "@libsql/client"],
    env: () =>
      "# A local file, relative to the working directory, or the URL of a libSQL server or Turso database.\n# Only a remote database needs the token.\nDATABASE_URL=file:./app.db\nDATABASE_AUTH_TOKEN=\n",
    gitignore: ["*.db", "*.db-shm", "*.db-wal"],
  },
};

const APPS = {
  server: { server: true, web: undefined },
  "server+router": { server: true, web: "router" },
  start: { server: false, web: "start" },
  "server+start": { server: true, web: "start" },
} as const;

/** An expected failure: the message is all the reader needs. */
class ScaffoldError extends Error {}

// --- helpers ---

const path = (...parts: string[]) => join(root, ...parts);
const read = (file: string) => Bun.file(file).text();
const write = (file: string, content: string) => Bun.write(file, content);
const copy = async (from: string, to: string) => write(to, await read(join(files, from)));

const editJson = async (file: string, edit: (json: Json) => Json | void) => {
  const json = JSON.parse(await read(file));
  await write(file, `${JSON.stringify(edit(json) ?? json, null, 2)}\n`);
};

/** For generated files with comments, which `editJson` cannot read. */
const replaceIn = async (file: string, from: string, to: string) => {
  const source = await read(file);
  if (!source.includes(from)) {
    throw new ScaffoldError(`${file} no longer contains \`${from}\`; adapt the edit to it.`);
  }
  await write(file, source.replace(from, () => to));
};

/** The script of a workspace that uses Effect. Errors and warnings fail it. */
const lintEffect = {
  "lint:effect": "effect-tsgo diagnostics --project tsconfig.json --format text --strict",
};

const step = async <T>(label: string, work: () => Promise<T>): Promise<T> => {
  const start = performance.now();
  try {
    const result = await work();
    console.log(`ok    ${label} (${((performance.now() - start) / 1000).toFixed(1)}s)`);
    return result;
  } catch (error) {
    console.log(`FAIL  ${label}`);
    throw error;
  }
};

/** Waits for every task, so nothing still writes files when the first error is reported. */
const all = async (tasks: Promise<unknown>[]) => {
  const failed = (await Promise.allSettled(tasks)).filter((result) => result.status === "rejected");
  if (failed.length > 0) {
    throw new ScaffoldError(failed.map(({ reason }) => reason?.message ?? reason).join("\n\n"));
  }
};

const run = async (command: string[], cwd = root) => {
  const child = Bun.spawn(command, {
    cwd,
    stdin: "ignore",
    stdout: "pipe",
    stderr: "pipe",
    timeout: COMMAND_TIMEOUT,
  });
  const [stdout, stderr, code] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);
  if (code !== 0) {
    const output = Bun.stripANSI(`${stdout}\n${stderr}`).trim().split("\n").slice(-40).join("\n");
    const shown = command.map((part) => (part === bun ? "bun" : part)).join(" ");
    throw new ScaffoldError(`\`${shown}\` exited with ${code} in ${cwd}\n${output}`);
  }
  return stdout;
};

// --- create ---

const createRoot = async (
  db: (typeof DATABASES)[keyof typeof DATABASES],
  mainApp: string,
  web?: string,
) => {
  const keep = new Map<string, string>();
  for (const file of ["README.md", "CLAUDE.md", ".gitignore"]) {
    if (existsSync(path(file))) keep.set(file, await read(path(file)));
  }

  const inRepo = Bun.spawnSync(["git", "rev-parse", "--is-inside-work-tree"], {
    cwd: root,
  }).success;
  if (!inRepo) await run(["git", "init"]);
  await run([bun, "init", "-y"]);

  // `bun init` also writes a sample entry point and docs that describe it.
  for (const file of ["index.ts", "README.md", "CLAUDE.md"]) await rm(path(file), { force: true });
  for (const [file, content] of keep) await write(path(file), content);

  const ignored = (await read(path(".gitignore")))
    .split("\n")
    .map((line) => line.trim().replace(/\/$/, ""));
  const missing = ["node_modules", "dist", ".env", ...db.gitignore].filter(
    (line) => !ignored.includes(line),
  );
  if (missing.length > 0) await appendFile(path(".gitignore"), `\n${missing.join("\n")}\n`);

  await editJson(path("package.json"), ({ name, scripts, ...rest }) => ({
    name,
    private: true,
    workspaces: ["apps/*", "packages/*"],
    ...rest,
    module: undefined,
    scripts: {
      ...scripts,
      dev: `bun run --filter @apps/${mainApp} dev`,
      build: `bun run --filter @apps/${mainApp} build`,
      ...(web && web !== mainApp
        ? {
            [`dev:${web}`]: `bun run --filter @apps/${web} dev`,
            [`build:${web}`]: `bun run --filter @apps/${web} build`,
          }
        : {}),
      format: "oxfmt",
      "format:check": "oxfmt --check",
      lint: "oxlint && bun run lint:effect",
      "lint:effect": "bun run --filter '*' lint:effect",
      test: "bun test --pass-with-no-tests",
    },
  }));

  await copy("oxfmtrc.json", path(".oxfmtrc.json"));
  await copy("oxlint.config.ts", path("oxlint.config.ts"));
  const options = '"compilerOptions": {';
  await replaceIn(path("tsconfig.json"), options, `${options}${effectPlugin(db)}`);
};

/** Settings of the Effect checker, which every workspace gets by extending the root tsconfig. */
const effectPlugin = ({ deps }: { deps: string[] }) => {
  const driver = deps.find((dep) => dep.startsWith("@effect/sql-"))!.replace("@latest", "");
  return `
    "plugins": [
      {
        "name": "@effect/language-service",
        // Drizzle's Effect driver is built on these.
        "allowedUnstableApis": ["${driver}", "effect/reactivity", "effect/sql"],
        "diagnosticSeverity": {
          // Our errors are told apart by their tag, so they need no brand as well.
          "schemaClassMissingBrand": "off"
        }
      }
    ],
`;
};

/** Checks every pull request, with the Bun version that made the project. */
const createCi = async () => {
  const workflow = path(".github/workflows/ci.yml");
  if (existsSync(workflow)) return;
  await write(workflow, (await read(join(files, "ci.yml"))).replace("{{bun}}", Bun.version));
};

const createPackages = async (dbKey: keyof typeof DATABASES) => {
  const db = DATABASES[dbKey];
  const createPackage = async (name: string, extra: Json = {}, compilerOptions?: Json) => {
    const dir = path("packages", name);
    const manifest = {
      name: `@packages/${name}`,
      private: true,
      type: "module",
      exports: { ".": "./src/index.ts" },
    };
    await write(
      join(dir, "package.json"),
      `${JSON.stringify({ ...manifest, ...extra }, null, 2)}\n`,
    );
    await write(
      join(dir, "tsconfig.json"),
      JSON.stringify(
        { extends: "../../tsconfig.json", compilerOptions, include: ["src"] },
        null,
        2,
      ),
    );
    await write(join(dir, "src/index.ts"), "export {};\n");
    return dir;
  };

  const database = await createPackage("database", {
    scripts: { generate: "drizzle-kit generate", ...lintEffect },
  });
  await copy(`database/${dbKey}.ts`, join(database, "src/client.ts"));
  await write(join(database, "src/schema/index.ts"), "export {};\n");
  await write(
    join(database, "src/index.ts"),
    `import type { EffectDrizzleQueryError } from "drizzle-orm/effect-core/errors";
import type { SqlError } from "effect/sql/SqlError";

export * from "./client.ts";
export * as schema from "./schema/index.ts";
// The query operators, so that \`packages/core\` does not depend on Drizzle itself. Add more as needed.
export { and, eq, ne, sql } from "drizzle-orm";

/** What a query or transaction fails with when the database itself fails. */
export type DatabaseError = EffectDrizzleQueryError | SqlError;
`,
  );
  await write(
    join(database, "drizzle.config.ts"),
    `import { defineConfig } from "drizzle-kit";

// Generates migration files only; migrations run through the drizzle-orm migrator.
export default defineConfig({
  dialect: "${db.dialect}",
  schema: "./src/schema/index.ts",
  out: "./drizzle",
});
`,
  );

  await createPackage("common");
  const core = await createPackage("core", {
    scripts: lintEffect,
    dependencies: { "@packages/database": "workspace:*" },
  });
  const api = await createPackage(
    "api",
    {
      exports: { ".": "./src/index.ts", "./contract": "./src/contract.ts" },
      scripts: lintEffect,
      dependencies: { "@packages/core": "workspace:*" },
    },
    { jsxImportSource: "hono/jsx" },
  );
  await cp(join(files, "core"), join(core, "src"), { recursive: true });
  if (dbKey === "postgres") {
    // Drizzle names raw statements differently there.
    const health = join(core, "src/health/check-health.ts");
    await write(health, (await read(health)).replace("db.run(", "db.execute("));
  }
  await cp(join(files, "api"), join(api, "src"), { recursive: true });
  await rename(join(api, "src/AGENTS.md"), join(api, "AGENTS.md"));

  // One at a time: they all write the same bun.lock.
  await run([bun, "add", "-D", "oxfmt", "oxlint", "@cloudflare/oxlint-config", "tsrs"]);
  // Exact: each release supports only certain TypeScript versions.
  await run([bun, "add", "-D", "--exact", "@effect/tsgo@latest"]);
  await run([bun, "add", ...db.deps], database);
  await run([bun, "add", "-D", "drizzle-kit@rc"], database);
  await run([bun, "add", "effect@latest"], core);
  await run([bun, "add", "hono", "effect@latest", "@hono/standard-validator"], api);
  await run([bun, "add", "-D", "@hono/cli"], api);
};

const createServer = async (work: string, env: string) => {
  await run(
    [bun, "create", "hono@latest", "server", "--template", "bun", "--install", "--pm", "bun"],
    work,
  );
  const app = join(work, "server");
  for (const leftover of ["node_modules", "bun.lock"]) {
    await rm(join(app, leftover), { recursive: true, force: true });
  }

  await editJson(join(app, "package.json"), (json) => {
    if (!json.scripts?.dev?.includes("src/index.ts")) {
      throw new ScaffoldError(
        "The Hono template no longer runs src/index.ts in its dev script; adapt createServer.",
      );
    }
    json.name = "@apps/server";
    json.scripts.build = "bun run build.ts";
    Object.assign(json.scripts, lintEffect);
    delete json.dependencies.hono;
    delete json.devDependencies?.["@hono/cli"];
    json.dependencies["@packages/api"] = "workspace:*";
    json.dependencies["@packages/core"] = "workspace:*";
  });
  await copy("server-index.ts", join(app, "src/index.ts"));
  await write(
    join(app, "tsconfig.json"),
    JSON.stringify({ extends: "../../tsconfig.json", include: ["src", "build.ts"] }, null, 2),
  );
  await copy("build-server.ts", join(app, "build.ts"));
  await copy("server-agents.md", join(app, "AGENTS.md"));
  await write(join(app, ".env.example"), `${ENV_HEADER}PORT=3000\n${env}`);

  const readme = join(app, "README.md");
  if (existsSync(readme)) {
    await write(
      readme,
      (await read(readme)).replace(/http:\/\/localhost:3000(?!\/api)/g, "$&/api"),
    );
  }
};

const ENV_HEADER = "# Copy to .env in this folder. Compiled binaries do not read it.\n";

const createWeb = async (work: string, kind: "router" | "start", name: string, env: string) => {
  const shared = [
    "--package-manager",
    "bun",
    "--no-git",
    "--no-intent",
    "--no-toolchain",
    "--no-install",
    "-y",
  ];
  const flags = kind === "router" ? ["--router-only"] : ["--no-examples", "--deployment", "nitro"];
  await run([bun, "x", "@tanstack/cli@latest", "create", name, ...flags, ...shared], work);
  const app = join(work, name);

  await editJson(join(app, "package.json"), (json) => {
    json.name = `@apps/${name}`;
    // The generator lags behind. The root's version is the one the Effect checker supports.
    delete json.devDependencies?.typescript;
    // The server owns port 3000.
    if (kind === "router") {
      json.scripts.dev = "vite dev --port 3001";
      return;
    }
    // `--bun` makes Bun.* available to the API code.
    json.scripts.dev = "bun --bun vite dev --port 3001";
    json.scripts.build = "bun --bun vite build && bun run build.ts";
    Object.assign(json.scripts, lintEffect);
    json.dependencies = {
      "@packages/api": "workspace:*",
      "@packages/core": "workspace:*",
      ...json.dependencies,
    };
  });
  // With the root's strictness, so that lint and `bun check` agree about this app.
  await replaceIn(join(app, "tsconfig.json"), "{", '{\n  "extends": "../../tsconfig.json",');
  await copy("vite-env.d.ts", join(app, "src/vite-env.d.ts"));
  if (kind === "router") {
    await replaceIn(
      join(app, "src/main.tsx"),
      "document.getElementById('app')!",
      "document.getElementById('app')\n\nif (!rootElement) {\n  throw new Error('index.html has no #app element.')\n}",
    );
    return;
  }

  const config = join(app, "vite.config.ts");
  const source = await read(config);
  const calls = source.match(/\bnitro\(\s*[{)]/g) ?? [];
  if (calls.length !== 1) {
    throw new ScaffoldError(
      `Expected one nitro({ ... }) call in the generated vite.config.ts, found ${calls.length}; adapt createWeb.`,
    );
  }
  const options =
    'preset: "bun", plugins: ["./startup.ts"], compressPublicAssets: { gzip: true, brotli: true }';
  await write(
    config,
    source.replace(/\bnitro\(\s*([{)])/, (_, next) =>
      next === "{" ? `nitro({ ${options}, ` : `nitro({ ${options} })`,
    ),
  );
  await copy("build-start.ts", join(app, "build.ts"));
  await copy("start-startup.ts", join(app, "startup.ts"));
  await copy("start-api-route.ts", join(app, "src/routes/api/$.ts"));
  await write(join(app, ".env.example"), `${ENV_HEADER}${env}`);
};

/** Nitro finds `libsql`, and so leaves its native file for Bun to embed, only if the app lists it. */
const addLibsqlToStart = async (app: string) => {
  const client = JSON.parse(
    await read(path("packages/database/node_modules/@libsql/client/package.json")),
  );
  const range = client.dependencies?.libsql;
  if (!range) {
    throw new ScaffoldError("@libsql/client no longer depends on libsql; adapt addLibsqlToStart.");
  }
  await editJson(path("apps", app, "package.json"), (json) => {
    json.dependencies.libsql = range;
  });
};

/** Returns the docs that already existed and were left alone. */
const createAgentDocs = async (server: boolean, web?: string) => {
  const apps = [
    `- \`apps/*\`: hosts. Apps depend on packages, never on each other.`,
    server &&
      "- `apps/server`: Read `apps/server/AGENTS.md` before changing how the server runs or builds.",
    web && `- \`apps/${web}\`: the web app, with its pages and components.`,
  ];
  const agents = (await read(join(files, "root-agents.md"))).replace(
    "{{apps}}",
    apps.filter(Boolean).join("\n"),
  );

  const kept: string[] = [];
  for (const [file, content] of [
    ["AGENTS.md", agents],
    ["CLAUDE.md", "@AGENTS.md\n"],
  ] as const) {
    if (existsSync(path(file))) kept.push(file);
    else await write(path(file), content);
  }
  return kept;
};

const installSkills = async (web: boolean) => {
  const matt = "https://github.com/mattpocock/skills/tree/main/skills";
  const sources = [
    ["bhaaratkrishnan/skills", "api-code-standards"],
    ["juliusbrussee/caveman", "caveman", "caveman-commit"],
    ["cursor/plugins", "deslop", "thermo-nuclear-code-quality-review"],
    // These two folders are the "Mattpocock Skills" group; the rest of the repo is drafts and one-offs.
    [`${matt}/engineering`, "*"],
    [`${matt}/productivity`, "*"],
    ...(web ? [["millionco/react-doctor", "react-doctor"]] : []),
  ];
  // One at a time: they all write the same skills-lock.json.
  for (const [source, ...skills] of sources) {
    await run([
      bun,
      "x",
      "skills@latest",
      "add",
      source!,
      "--skill",
      ...skills,
      "-a",
      "universal",
      "claude-code",
      "-y",
    ]);
  }
};

// --- verify ---

const expect = (condition: unknown, message: string) => {
  if (!condition) throw new ScaffoldError(message);
};

/** The compiled binary must exit, and name the variable, when the database variable is empty. */
const checkMissingVariable = async (dir: string, app: string) => {
  const child = Bun.spawn([join(dir, "server")], {
    cwd: dir,
    env: { ...process.env, PORT: "0", DATABASE_URL: "", DATABASE_PATH: "" },
    stdout: "ignore",
    stderr: "pipe",
    timeout: 10_000,
  });
  const [stderr, code] = await Promise.all([new Response(child.stderr).text(), child.exited]);
  expect(
    code === 1 && /DATABASE_(URL|PATH)/.test(stderr),
    `apps/${app}/dist/server did not refuse to start without its database variable: exit ${code}\n${stderr.slice(0, 500)}`,
  );
};

/** Runs the compiled binary from an empty folder, as on a machine with nothing else installed. */
const checkBinary = async (app: string, isWeb: boolean) => {
  const dir = await mkdtemp(join(tmpdir(), "scaffold-run-"));
  await cp(path("apps", app, "dist/server"), join(dir, "server"));
  const probe = Bun.serve({ port: 0, fetch: () => new Response() });
  const port = probe.port!;
  await probe.stop(true);
  const log = join(dir, "server.log");

  const child = Bun.spawn([join(dir, "server")], {
    cwd: dir,
    env: {
      ...process.env,
      PORT: String(port),
      DATABASE_URL: "file:./verify.db",
      DATABASE_PATH: "./verify.db",
    },
    stdout: "ignore",
    stderr: Bun.file(log),
  });
  const get = (url: string, init?: RequestInit) =>
    fetch(new URL(url, `http://localhost:${port}`), { ...init, signal: AbortSignal.timeout(5000) });
  try {
    let api: Response | undefined;
    for (let attempt = 0; attempt < 100 && !api && child.exitCode === null; attempt++) {
      api = await get("/api").catch(() => undefined);
      if (!api) await Bun.sleep(100);
    }
    expect(
      api,
      `apps/${app}/dist/server did not start listening on PORT=${port}\n${(await read(log)).slice(0, 500)}`,
    );
    const body = await api!.text();
    expect(
      body === "Hello Hono!",
      `apps/${app}: /api answered ${api!.status} ${body.slice(0, 200)}`,
    );
    // Opens a database file, so the native driver is in the binary. PostgreSQL would need a server.
    const usesFile = !(await read(path("packages/database/drizzle.config.ts"))).includes(
      "postgresql",
    );
    if (usesFile && existsSync(path("packages/core/src/health"))) {
      const health = await get("/api/health");
      expect(health.ok, `apps/${app}: /api/health answered ${health.status}`);
    }
    if (existsSync(path("packages/core/src/platform/env.ts"))) {
      await checkMissingVariable(dir, app);
    }
    if (!isWeb) return;

    const page = await get("/");
    const html = await page.text();
    expect(page.ok && html.includes("<html"), `apps/${app}: / answered ${page.status}, not a page`);
    const assets = [...new Set(html.match(/\/assets\/[^"'\s)<>\\]+/g) ?? [])];
    expect(
      assets.some((asset) => asset.endsWith(".js")),
      `apps/${app}: the page links no /assets/*.js`,
    );
    for (const asset of assets) {
      const response = await get(asset);
      expect(response.ok, `apps/${app}: ${asset} answered ${response.status}`);
    }
    const encodings = await Promise.all(
      assets
        .filter((asset) => asset.endsWith(".js"))
        .map(async (asset) =>
          (await get(asset, { headers: { "Accept-Encoding": "br" } })).headers.get(
            "content-encoding",
          ),
        ),
    );
    expect(encodings.includes("br"), `apps/${app}: no JS file is served with brotli`);
  } finally {
    child.kill();
    await child.exited;
    await rm(dir, { recursive: true, force: true });
  }
};

const verify = async () => {
  const apps = await readdir(path("apps"));
  await all([
    step("format check", () => run([bun, "run", "format:check"])),
    ...apps.map((app) =>
      step(`build apps/${app}`, () => run([bun, "run", "build"], path("apps", app))),
    ),
  ]);
  // After the builds: they generate routeTree.gen.ts, which the types need.
  await step("type check", () => run([bun, "check"]));
  await step("lint", () => run([bun, "run", "lint"]));
  await all(
    apps.map((app) =>
      existsSync(path("apps", app, "build.ts"))
        ? step(`run apps/${app}/dist/server`, () =>
            checkBinary(app, existsSync(path("apps", app, "vite.config.ts"))),
          )
        : step(`static files in apps/${app}/dist`, async () =>
            expect(
              existsSync(path("apps", app, "dist/index.html")),
              `apps/${app}/dist/index.html is missing`,
            ),
          ),
    ),
  );
};

// --- main ---

const options = () => {
  const { values } = parseArgs({
    options: {
      apps: { type: "string" },
      db: { type: "string" },
      web: { type: "string", default: "web" },
      "no-skills": { type: "boolean", default: false },
    },
  });
  const { apps = "", db = "", web } = values;
  expect(Object.hasOwn(APPS, apps), `--apps must be one of: ${Object.keys(APPS).join(", ")}`);
  expect(Object.hasOwn(DATABASES, db), `--db must be one of: ${Object.keys(DATABASES).join(", ")}`);
  expect(
    /^[a-z][a-z0-9-]*$/.test(web) && web !== "server",
    `--web must be a lowercase name other than "server"`,
  );
  return {
    apps: APPS[apps as keyof typeof APPS],
    db: db as keyof typeof DATABASES,
    web,
    skills: !values["no-skills"],
  };
};

const scaffold = async () => {
  const { apps, db: dbKey, web: webName, skills } = options();
  expect(
    Bun.semver.satisfies(Bun.version, ">=1.5.0"),
    `Bun 1.5 or newer is needed for \`bun check\` and AOT; this is ${Bun.version}`,
  );
  const taken = [
    "package.json",
    "bun.lock",
    "tsconfig.json",
    "index.ts",
    ".oxfmtrc.json",
    "oxlint.config.ts",
    "apps",
    "packages",
  ].filter((file) => existsSync(path(file)));
  expect(
    taken.length === 0,
    `This folder already has ${taken.join(", ")}. The script only starts new projects.`,
  );

  const db = DATABASES[dbKey];
  const web = apps.web && webName;
  const project = basename(root)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_");
  const env = db.env(project);
  const work = await mkdtemp(join(tmpdir(), "scaffold-"));
  let kept: string[] = [];

  try {
    await step("root", () => createRoot(db, apps.server ? "server" : webName, web));

    // Skills touch no project file, so they install while everything else runs.
    const skillsDone = skills
      ? step("agent skills", () => installSkills(Boolean(web))).then(
          () => undefined,
          (error: Error) => error,
        )
      : Promise.resolve(undefined);

    try {
      // Apps are generated outside the workspace, so half-written ones never meet `bun add`.
      await all([
        step("packages", () => createPackages(dbKey)),
        ...(apps.server ? [step("apps/server", () => createServer(work, env))] : []),
        ...(apps.web
          ? [step(`apps/${webName}`, () => createWeb(work, apps.web, webName, env))]
          : []),
      ]);
      await step("install and format", async () => {
        await mkdir(path("apps"));
        for (const app of [apps.server && "server", web].filter(
          (name) => typeof name === "string",
        )) {
          await cp(join(work, app), path("apps", app), { recursive: true });
        }
        if (dbKey === "libsql" && apps.web === "start") await addLibsqlToStart(webName);
        kept = await createAgentDocs(apps.server, web);
        await createCi();
        await run([bun, "install"]);
        // The generators' own code, in our style. What cannot be fixed shows in the lint check.
        await run([bun, "x", "oxlint", "--fix", "--quiet"]).catch(() => undefined);
        await run([bun, "run", "format"]);
      });
      await verify();
    } finally {
      const error = await skillsDone;
      if (error) console.log(`\nAgent skills failed:\n${error.message}`);
      if (error) process.exitCode = 1;
    }
  } finally {
    await rm(work, { recursive: true, force: true });
  }

  for (const file of kept) {
    console.log(
      file === "CLAUDE.md"
        ? "\nKept your CLAUDE.md. Add the line `@AGENTS.md` to it."
        : `\nKept your AGENTS.md. Merge in what it lacks from ${join(files, "root-agents.md")}.`,
    );
  }
  console.log(
    process.exitCode
      ? "\nThe project is ready, without all agent skills."
      : "\nDone. Every check passed.",
  );
};

try {
  if (Bun.argv[2] === "verify") {
    await verify();
    console.log("\nEvery check passed.");
  } else {
    await scaffold();
  }
} catch (error) {
  const badFlag =
    error instanceof TypeError &&
    "code" in error &&
    String(error.code).startsWith("ERR_PARSE_ARGS");
  if (!(error instanceof ScaffoldError) && !badFlag) throw error;
  console.error(`\n${(error as Error).message}`);
  process.exit(1);
}
