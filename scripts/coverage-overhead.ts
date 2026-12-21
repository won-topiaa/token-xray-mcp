/**
 * What the coverage field costs on the developer-docs holdouts (v26–v28, pages stored locally under tmp/),
 * and how often it raises `partial` on answers the judges scored correct (a false-alarm proxy).
 *
 *   npx tsx scripts/coverage-overhead.ts [tmp/holdout-dev-v26 tmp/holdout-dev-v27 tmp/holdout-dev-v28]
 *
 * Offline: reads the frozen HTML, never the network.
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { analyzeFetched, countTokens } from "../src/core/analyzer.js";
import { adaptiveReadResult } from "../src/mcp/server.js";

const dirs = process.argv.slice(2).length ? process.argv.slice(2)
  : ["tmp/holdout-dev-v26", "tmp/holdout-dev-v27", "tmp/holdout-dev-v28"];

type Row = { question: string; valid?: boolean; adaptive?: { outcome?: string } };
let questions = 0;
let withCoverage = 0;
let partial = 0;
let overhead = 0;
let delivered = 0;
let maxOverhead = 0;
const short = { questions: 0, withCoverage: 0, overhead: 0, delivered: 0 };
const flags = { correct: 0, correctPartial: 0, wrong: 0, wrongPartial: 0 };
// Partial flags on questions whose reference answer is "the page does not say": there the flag is right.
let partialWhereAnswerAbsent = 0;

for (const dir of dirs) {
  if (!existsSync(dir)) { console.error(`missing ${dir}`); continue; }
  const results = existsSync(`${dir}/results.json`) ? JSON.parse(readFileSync(`${dir}/results.json`, "utf8")) : undefined;
  const verdicts = new Map<string, boolean>();
  for (const row of (results?.rows ?? []) as Row[]) {
    if (row.valid === false || !row.adaptive?.outcome) continue;
    verdicts.set(row.question, row.adaptive.outcome === "correct");
  }
  for (const file of readdirSync(dir).filter(name => /^source-\d+\.json$/.test(name))) {
    const source = JSON.parse(readFileSync(`${dir}/${file}`, "utf8"));
    const report = analyzeFetched(source.fetched);
    for (const { question, required } of source.questions as { question: string; required?: string[] }[]) {
      questions++;
      const result = adaptiveReadResult(report, { query: question });
      const texts = result.content.map(block => block.text);
      const receipt = JSON.parse(texts.at(-1)!) as Record<string, unknown>;
      const total = texts.reduce((n, text) => n + countTokens(text), 0);
      delivered += total;
      const isShort = report.markdownTokens < 2000;
      if (isShort) { short.questions++; short.delivered += total; }
      if (!receipt.coverage) continue;
      withCoverage++;
      const { coverage, ...rest } = receipt;
      const cost = countTokens(texts.at(-1)!) - countTokens(JSON.stringify(rest));
      overhead += cost;
      maxOverhead = Math.max(maxOverhead, cost);
      if (isShort) { short.withCoverage++; short.overhead += cost; }
      const isPartial = (coverage as { partial: boolean }).partial;
      if (isPartial) partial++;
      if (isPartial && (required ?? []).some(r => /\binsufficient\b/i.test(r))) partialWhereAnswerAbsent++;
      const correct = verdicts.get(question);
      if (correct === true) { flags.correct++; if (isPartial) flags.correctPartial++; }
      if (correct === false) { flags.wrong++; if (isPartial) flags.wrongPartial++; }
    }
  }
}

const pct = (a: number, b: number) => b ? `${(100 * a / b).toFixed(2)}%` : "n/a";
console.log(JSON.stringify({
  questions, withCoverage, partial, partialWhereAnswerAbsent,
  overheadTokens: overhead, deliveredTokens: delivered, overheadShareOfDelivered: pct(overhead, delivered),
  avgOverheadWhenPresent: withCoverage ? Number((overhead / withCoverage).toFixed(1)) : 0, maxOverhead,
  shortPages: { ...short, overheadShareOfDelivered: pct(short.overhead, short.delivered) },
  partialOnJudgedCorrect: `${flags.correctPartial}/${flags.correct}`,
  partialOnJudgedWrong: `${flags.wrongPartial}/${flags.wrong}`,
}, null, 2));
