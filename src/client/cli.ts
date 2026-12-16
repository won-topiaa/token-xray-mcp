import { parseArgs } from "node:util";
import { readAdaptive } from "./adaptive.js";

try {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: { "max-tokens": { type: "string" }, "max-sections": { type: "string" } },
  });
  if (positionals.length !== 2) throw new Error('Usage: npm run --silent read -- <url> "<question>" [--max-tokens N] [--max-sections N]');
  const [url, query] = positionals;
  const { markdown, ...decision } = await readAdaptive(url, {
    query,
    ...(values["max-tokens"] === undefined ? {} : { maxTokens: Number(values["max-tokens"]) }),
    ...(values["max-sections"] === undefined ? {} : { maxSections: Number(values["max-sections"]) }),
  });
  process.stdout.write(markdown);
  console.error(JSON.stringify(decision));
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
