import { readFile, writeFile } from "node:fs/promises";
import { analyzeFetched, countTokens, type FetchResult } from "../src/core/analyzer.js";
import { answerQuestions } from "./answer-questions.js";
import { sha256 } from "./evidence-block.js";
import { connectMeter } from "./meter-mcp-read.js";

async function main(dir: string) {
  const { pages } = JSON.parse(await readFile(`${dir}/frozen.json`, "utf8")) as {
    pages: Record<string, { hash: string; fetched: FetchResult }>;
  };
  const rows = [];
  for (const [url, { hash, fetched }] of Object.entries(pages)) {
    if (hash !== sha256(fetched.html)) throw new Error(`Frozen source changed: ${url}`);
    const report = analyzeFetched(fetched);
    const meter = await connectMeter(report);
    try {
      for (const q of answerQuestions.filter(q => q.url === url)) {
        const old = await meter.twoStep(url, q.question);
        const optimized = await meter.oneStep(url, q.question);
        if (old.text !== optimized.text) throw new Error(`Selected evidence changed for ${q.id}`);
        const body = countTokens(old.text);
        const twoStep = old.outline.request + old.outline.response + old.read.request + old.read.response;
        const oneStep = optimized.read.request + optimized.read.response;
        rows.push({ id: q.id, family: q.family, url, markdown: report.markdownTokens, body, twoStep, oneStep,
          outlineRequest: old.outline.request, outlineResponse: old.outline.response, readRequest: old.read.request,
          readResponseExtra: old.read.response - body, oneStepRequest: optimized.read.request,
          oneStepResponseExtra: optimized.read.response - body, sectionCount: report.sections.length,
          selectedCount: old.sectionIds.length });
      }
    } finally { await meter.close(); }
  }
  if (rows.length !== answerQuestions.length) throw new Error("Missing pilot questions");
  const expensive = rows.filter(r => r.twoStep > r.markdown);
  const totals = rows.reduce((acc, r) => ({ markdown: acc.markdown + r.markdown, twoStep: acc.twoStep + r.twoStep,
    oneStep: acc.oneStep + r.oneStep }), { markdown: 0, twoStep: 0, oneStep: 0 });
  const summary = { ...totals, identicalPayloads: rows.length, twoStepMoreExpensive: expensive.length,
    oneStepMoreExpensive: rows.filter(r => r.oneStep > r.markdown).length,
    expensiveBecauseBodyAloneIsLarger: expensive.filter(r => r.body > r.markdown).length };
  await writeFile(`${dir}/mcp-cost-comparison.json`, JSON.stringify({ summary, rows }, null, 2) + "\n", { flag: "wx" });
  console.table(expensive.map(({ id, markdown, body, twoStep, oneStep, outlineRequest, outlineResponse, readRequest, readResponseExtra }) =>
    ({ id, markdown, body, twoStep, oneStep, outlineRequest, outlineResponse, readRequest, readResponseExtra })));
  console.log(JSON.stringify(summary, null, 2));
}

main(process.argv[2] ?? "tmp/answer-pilot-v1").catch(error => { console.error(error); process.exitCode = 1; });
