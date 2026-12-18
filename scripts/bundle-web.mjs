// Bundles the web server into one ESM file for Amplify's Node.js adapter.
// The AWS Node runtime refuses require() of ES modules, which jsdom's dependencies need;
// a bundle inlines them. jsdom resolves a helper file for synchronous XMLHttpRequest at load
// time; this server never runs page scripts, so the lookup is replaced by a name that is never read.
import { build } from "esbuild";
import { readFileSync, writeFileSync } from "node:fs";

const outfile = "build/web/server.mjs";
await build({
  entryPoints: ["dist/src/web/main.js"],
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node22",
  outfile,
  external: ["canvas", "playwright", "bufferutil", "utf-8-validate"],
  banner: { js: "import { createRequire as __createRequire } from 'node:module'; const require = __createRequire(import.meta.url);" },
  logLevel: "warning",
});
const code = readFileSync(outfile, "utf8");
// esbuild may rename require (for example __require), so match any identifier before .resolve.
const lookup = /[\w$]*require\.resolve\("\.\/xhr-sync-worker\.js"\)/g;
if (!lookup.test(code)) throw new Error("Expected jsdom's sync XHR worker lookup in the bundle");
writeFileSync(outfile, code.replace(lookup, '"./xhr-sync-worker.unavailable.js"'));
