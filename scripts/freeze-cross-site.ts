import { writeFile } from "node:fs/promises";
import { fetchHtml } from "../src/core/analyzer.js";
import { explicitSourceBlock, sha256 } from "./evidence-block.js";
import { crossSiteQuestions } from "./cross-site-questions.js";

async function main() {
  const pages = new Map<string, { html: string; hash: string }>();
  const failures: string[] = [];
  for (const question of crossSiteQuestions) {
    try {
      if (!pages.has(question.url)) {
        const fetched = await fetchHtml(question.url);
        if (fetched.partial) throw new Error("Fetched source is partial");
        pages.set(question.url, { html: fetched.html, hash: sha256(fetched.html) });
      }
    } catch (error) {
      failures.push(`${question.id}: ${String(error)}`);
    }
  }
  if (failures.length) throw new Error(failures.join("\n"));
  const labels = crossSiteQuestions.map(question => {
    const page = pages.get(question.url)!;
    const block = explicitSourceBlock(page.html, question.selector, question.cue);
    return { id: question.id, url: question.url, question: question.question, selector: question.selector,
      cue: question.cue, sourceHash: page.hash, blockHash: block.hash, candidateCount: block.candidateCount };
  });
  const result = {
    frozenAt: new Date().toISOString(),
    questionHash: sha256(JSON.stringify(crossSiteQuestions)),
    questionCount: labels.length,
    pageCount: pages.size,
    sourcePageHashes: Object.fromEntries([...pages].map(([url, page]) => [url, page.hash])),
    labels,
    protocol: "Each label is manually authored with an explicit selector and cue before retrieval benchmarking. The source must have exactly one matching leaf element; duplicate/absent candidates remain unscorable and in the denominator. The exact normalized element text is hashed. No shortest-match or answer-checklist inference is used. This is a source-block retention protocol, not semantic answer grading.",
  };
  await writeFile("cross-site-label-validation.json", JSON.stringify(result, null, 2) + "\n", { flag: "wx" });
  console.log(JSON.stringify({ questions: labels.length, pages: pages.size,
    unscorable: labels.filter(label => !label.blockHash).length,
    ambiguous: labels.filter(label => label.candidateCount > 1).length }));
}

main().catch(error => { console.error(error); process.exitCode = 1; });
