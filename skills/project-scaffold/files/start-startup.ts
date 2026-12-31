import { findEnvError } from "@packages/core";

// Nitro runs this before the server accepts requests. Under `vite dev`, a missing variable shows in
// the log of the first request that needs it.
if (!import.meta.dev) {
  const envError = await findEnvError();
  if (envError) {
    console.error(envError);
    process.exit(1);
  }
}

// Nitro expects a plugin function.
export default () => {};
