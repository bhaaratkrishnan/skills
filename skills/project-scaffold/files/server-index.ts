import { findEnvError } from "@packages/core";

// Bun starts the server from the default export only after this file has run.
const envError = await findEnvError();
if (envError) {
  console.error(envError);
  process.exit(1);
}

export { default } from "@packages/api";
