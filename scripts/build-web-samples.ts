// Measures the bundled sample pages for the web app, so the samples work with zero server calls.
// Usage: npx tsx scripts/build-web-samples.ts   (writes web/public/samples/*.json)
import { mkdirSync, writeFileSync } from "node:fs";
import { xray } from "../src/web/server.js";

const samples = [
  { id: "api-docs", family: "API reference", url: "https://nodejs.org/api/path.html",
    question: "What does path.basename return when a suffix is given?",
    license: "MIT (Node.js documentation)", licenseUrl: "https://github.com/nodejs/node/blob/main/LICENSE" },
  { id: "guide", family: "Guide / tutorial", url: "https://developer.mozilla.org/en-US/docs/Web/API/Fetch_API/Using_Fetch",
    question: "How do you cancel a fetch request?",
    license: "CC BY-SA 2.5 (MDN contributors)", licenseUrl: "https://developer.mozilla.org/en-US/docs/MDN/Writing_guidelines/Attrib_copyright_license" },
  { id: "engineering", family: "Engineering article", url: "https://go.dev/blog/errors-are-values",
    question: "What does the errWriter type do?",
    license: "CC BY 4.0 (The Go Authors)", licenseUrl: "https://go.dev/copyright" },
  { id: "help-center", family: "Help center", url: "https://docs.github.com/en/actions/reference/limits",
    question: "What is the maximum job execution time on a GitHub-hosted runner?",
    license: "CC BY 4.0 (GitHub, Inc.)", licenseUrl: "https://github.com/github/docs/blob/main/LICENSE" },
];

mkdirSync("web/public/samples", { recursive: true });
const index = [];
for (const sample of samples) {
  const result = await xray(sample.url, sample.question);
  const { id, family, license, licenseUrl } = sample;
  writeFileSync(`web/public/samples/${id}.json`, `${JSON.stringify({ ...result, sample: { id, family, license, licenseUrl } }, null, 1)}\n`);
  index.push({ id, family, title: result.title, url: result.url, question: sample.question });
  const t = result.tokens;
  console.log(`${id}: raw ${t.raw} md ${t.markdown} outline ${t.outline} read ${t.read} (${result.read?.strategy}) — ${result.title}`);
}
writeFileSync("web/public/samples/index.json", `${JSON.stringify(index, null, 1)}\n`);
