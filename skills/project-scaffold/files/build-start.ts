import Bun from "bun";

await Bun.build({
  entrypoints: ["./.output/server/index.mjs"],
  target: "bun",
  compile: {
    // Without `aot`, the embedded client files return 404.
    aot: true,
    assets: ["./.output/public"],
    outfile: "./dist/server",
  },
});
