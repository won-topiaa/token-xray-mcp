import { readFile, writeFile } from "node:fs/promises";
import { fetchHtml } from "../src/core/analyzer.js";
import { holdoutQuestions } from "./holdout-questions.js";
import { sha256, sourceAnswerBlock } from "./evidence-block.js";

async function main() {
  const rawValidation = await readFile("holdout-label-validation.json", "utf8");
  const prior = JSON.parse(rawValidation) as { labels: { url: string; sourceHash: string }[] };
  const urls = [...new Set(holdoutQuestions.map(([url]) => url))];
  const source = new Map<string, string>();
  const queue = [...urls];
  await Promise.all(Array.from({ length: 5 }, async () => {
    while (queue.length) {
      const url = queue.shift()!;
      const fetched = await fetchHtml(url);
      const expected = prior.labels.find(label => label.url === url)?.sourceHash;
      if (fetched.partial || !expected || sha256(fetched.html) !== expected)
        throw new Error(`Reference snapshot changed or was partial: ${url}`);
      source.set(url, fetched.html);
    }
  }));
  const labels = holdoutQuestions.map(([url, question, cue, criteria], index) => {
    const html = source.get(url)!;
    const { hash, length, candidateCount } = sourceAnswerBlock(html, cue, criteria);
    return { id: `pilot-${index}`, url, question, blockHash: hash, blockLength: length, candidateCount };
  });
  const result = {
    generatedAt: new Date().toISOString(), questions: labels.length, sourceValidationHash: sha256(rawValidation),
    questionHash: sha256(JSON.stringify(holdoutQuestions)), labels,
    methodology: "Pilot-only post-hoc criterion: each cue and all manually authored terms must co-occur within a single source p/dd/li/dt block. If multiple distinct blocks qualify, the shortest is selected and candidateCount records ambiguity. A null hash is an unscorable label, not a pass. The block text is not persisted; the hash and length let a same-snapshot replay verify it.",
  };
  await writeFile("pilot-block-validation.json", JSON.stringify(result, null, 2) + "\n", { flag: "wx" });
  console.log(JSON.stringify({ questions: labels.length, unscorable: labels.filter(l => !l.blockHash).length,
    multipleEligibleBlocks: labels.filter(l => l.candidateCount > 1).length }));
}

main().catch(error => { console.error(error); process.exitCode = 1; });
