import Bun from "bun";

await Bun.build({
  entrypoints: ["./src/index.ts"],
  target: "bun",
  compile: {
    aot: true,
    outfile: "./dist/server",
  },
});
