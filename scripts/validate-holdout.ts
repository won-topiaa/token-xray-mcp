import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { JSDOM } from "jsdom";
import { fetchHtml } from "../src/core/analyzer.js";
import { holdoutQuestions } from "./holdout-questions.js";

const hash = (s: string) => createHash("sha256").update(s).digest("hex");
const normalize = (s: string) => s.normalize("NFC").toLowerCase().replace(/[\p{P}\p{S}]+/gu, " ").replace(/\s+/g, " ").trim();
const pages = new Map<string, { html: string; hash: string }>();

async function main() {
  if (holdoutQuestions.length < 100) throw new Error(`Expected at least 100 labels, got ${holdoutQuestions.length}`);
  const urls = [...new Set(holdoutQuestions.map(([url]) => url))];
  const queue = [...urls];
  const workers = Array.from({ length: 5 }, async () => {
    while (queue.length) {
      const url = queue.shift()!;
      const fetched = await fetchHtml(url);
      if (fetched.partial) throw new Error(`Source fetch was partial: ${url}`);
      pages.set(url, { html: fetched.html, hash: hash(fetched.html) });
    }
  });
  await Promise.all(workers);
  const labels = holdoutQuestions.map(([url, question, cue, criteria], i) => {
    const source = pages.get(url);
    if (!source) throw new Error(`Missing fetched page ${url}`);
    const doc = new JSDOM(source.html).window.document;
    const nodes = [...doc.querySelectorAll("main p, main dd, main li, main dt, article p, article dd, article li, article dt, p, dd, li, dt")];
    const normalizedNodes = nodes.map(node => normalize(node.textContent ?? ""));
    const cueCount = normalizedNodes.filter(text => text.includes(normalize(cue))).length;
    const criterionSupport = criteria.every(group => group.some(term =>
      normalizedNodes.some(text => text.includes(normalize(term)))));
    doc.defaultView?.close();
    return { id: `holdout-${i}`, url, question, cue, cueCount, criterionSupport, sourceHash: source.hash };
  });
  const invalid = labels.filter(label => !label.cueCount || !label.criterionSupport);
  if (invalid.length) throw new Error(`Unvalidated references: ${JSON.stringify(invalid)}`);
  const sourceHashes: Record<string, string> = {};
  for (const file of ["scripts/holdout-questions.ts", "scripts/validate-holdout.ts"])
    sourceHashes[file] = hash(await readFile(file, "utf8"));
  const result = {
    generatedAt: new Date().toISOString(), questions: labels.length, uniquePages: urls.length,
    sourceHashes, labels,
    methodology: "Before selector evaluation: fetched each official page, checked every cue and all answer-criterion groups against source paragraphs/definition lists, and recorded full HTML SHA-256. Cue uniqueness is reported; this validates source presence, not the semantic correctness of the question or policy outcome.",
  };
  const output = process.argv.find(arg => arg.startsWith("--output="))?.slice("--output=".length)
    ?? "holdout-label-validation.json";
  await writeFile(output, JSON.stringify(result, null, 2) + "\n", { flag: "wx" });
  console.log(JSON.stringify({ questions: labels.length, uniquePages: urls.length,
    ambiguousCues: labels.filter(label => label.cueCount > 1).map(label => label.id) }));
}

main().catch(error => { console.error(error); process.exitCode = 1; });
