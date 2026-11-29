// Bundles the MCP server into one ESM file. The createRequire shim lets bundled
// CommonJS dependencies (undici) call require() on Node built-ins.
import { renameSync } from "node:fs";
import { build } from "esbuild";

// Several test files run this script at the same time and others start the bundle while it is being
// built. Write to a file of our own and rename it into place, so a reader sees the old or the new
// bundle and never half of one.
const out = "packages/lychgate-mcp/dist/index.js";
const tmp = `${out}.${process.pid}.tmp`;

await build({
  entryPoints: ["packages/lychgate-mcp/src/index.ts"],
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node20",
  banner: {
    js: "#!/usr/bin/env node\nimport { createRequire as __lgCreateRequire } from \"node:module\";\nconst require = __lgCreateRequire(import.meta.url);",
  },
  outfile: tmp,
});
renameSync(tmp, out);
