import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { JSDOM } from "jsdom";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { marked } from "marked";
import { analyzeFetched, countTokens, fetchHtml } from "../src/core/analyzer.js";
import { createServer } from "../src/mcp/server.js";
import { freshQuestions } from "./fresh-questions.js";
import { holdoutQuestions } from "./holdout-questions.js";
import { renderedVisible, sourceAnswerBlock } from "./evidence-block.js";

const normalize = (s: string) => s.normalize("NFC").toLowerCase().replace(/[\p{P}\p{S}]+/gu, " ").replace(/\s+/g, " ").trim();
const hash = (s: string) => createHash("sha256").update(s).digest("hex");
function rendered(markdown: string) {
  const html = marked.parse(markdown, { async: false });
  return normalize(JSDOM.fragment(html).textContent ?? "");
}
const strategies = ["fixed-2", "fixed-3", "fixed-4", "budget-1000", "budget-2000", "adaptive"] as const;
type Strategy = typeof strategies[number];
type RecordRow = {
  id: string; url: string; strategy: Strategy; extractionCuePresent: boolean; sectionCuePresent: boolean;
  extractionRubricComplete: boolean;
  referenceCuePresent: boolean; rubricComplete: boolean;
  blockScorable: boolean; fullMarkdownBlockPresent: boolean | null; sectionBlockPresent: boolean | null;
  deliveredBlockPresent: boolean | null;
  sectionCount: number; calls: number; requestTokens: number; responseTokens: number;
  responseTextTokens: number; deliveredTokens: number; directMarkdownTokens: number;
};

async function main() {
  const isPilot = process.argv.includes("--pilot");
  const scoreBlocks = isPilot && process.argv.includes("--blocks");
  const compareBudgets = scoreBlocks && process.argv.includes("--budgets");
  const questionSet = isPilot ? holdoutQuestions : freshQuestions;
  const idPrefix = isPilot ? "pilot" : "fresh";
  const validation = isPilot ? JSON.parse(await readFile("holdout-label-validation.json", "utf8")) as {
    labels: { url: string; sourceHash: string }[];
  } : undefined;
  const blockValidation = scoreBlocks ? JSON.parse(await readFile("pilot-block-validation.json", "utf8")) as {
    questionHash: string; sourceValidationHash: string;
    labels: { id: string; blockHash: string | null; candidateCount: number }[];
  } : undefined;
  if (blockValidation && blockValidation.questionHash !== hash(JSON.stringify(holdoutQuestions)))
    throw new Error("Block labels changed after source validation");
  if (blockValidation && blockValidation.sourceValidationHash !== hash(await readFile("holdout-label-validation.json", "utf8")))
    throw new Error("Source validation changed after block validation");
  const output: RecordRow[] = [];
  const snapshots = new Map<string, { report: ReturnType<typeof analyzeFetched>; rawHash: string; html: string }>();
  const sourcePageHashes: Record<string, string> = {};
  for (const [i, item] of questionSet.entries()) {
    const [url, question, third, fourth, fifth] = item;
    const cue = (isPilot ? third : fourth) as string;
    const criteria = (isPilot ? fourth : fifth) as readonly (readonly string[])[];
    let snapshot = snapshots.get(url);
    if (!snapshot) {
      const fetched = await fetchHtml(url);
      if (fetched.partial) throw new Error(`Partial source: ${url}`);
      const rawHash = hash(fetched.html);
      const expectedHash = validation?.labels.find(label => label.url === url)?.sourceHash;
      if (expectedHash && rawHash !== expectedHash)
        throw new Error(`Source changed after holdout validation: ${url}`);
      snapshot = { report: analyzeFetched(fetched), rawHash, html: fetched.html };
      snapshots.set(url, snapshot);
    }
    sourcePageHashes[url] = snapshot.rawHash;
    const report = snapshot.report;
    const renderedMarkdown = rendered(report.markdown);
    const renderedSections = rendered(report.sections.map(s => s.markdown).join("\n\n"));
    const block = scoreBlocks ? sourceAnswerBlock(snapshot.html, cue, criteria) : null;
    if (blockValidation && (blockValidation.labels[i]?.id !== `pilot-${i}`
      || block?.hash !== blockValidation.labels[i].blockHash
      || block?.candidateCount !== blockValidation.labels[i].candidateCount))
      throw new Error(`Answer block changed after validation: ${i}`);
    const fullMarkdownBlockPresent = block?.text ? renderedVisible(report.markdown).includes(block.text) : null;
    const sectionBlockPresent = block?.text
      ? renderedVisible(report.sections.map(s => s.markdown).join("\n\n")).includes(block.text) : null;
    const pageRows: RecordRow[] = [];
    for (const strategy of compareBudgets ? strategies : ["fixed-2", "fixed-4", "adaptive"] as const) {
      const row: RecordRow = { id: `${idPrefix}-${i}`, url, strategy, referenceCuePresent: false, rubricComplete: false,
        extractionCuePresent: renderedMarkdown.includes(normalize(cue)),
        sectionCuePresent: renderedSections.includes(normalize(cue)),
        extractionRubricComplete: criteria.every(group => group.some(term => renderedMarkdown.includes(normalize(term)))),
        blockScorable: !!block?.text, fullMarkdownBlockPresent, sectionBlockPresent, deliveredBlockPresent: null,
        sectionCount: 0, calls: 0, requestTokens: 0, responseTokens: 0, responseTextTokens: 0, deliveredTokens: 0,
        directMarkdownTokens: report.markdownTokens };
      pageRows.push(row);
      const server = createServer(async () => report);
      const client = new Client({ name: `read-strategy-${strategy}`, version: "1" });
      const [c, s] = InMemoryTransport.createLinkedPair();
      let active = false;
      for (const [transport, field] of [[c, "requestTokens"], [s, "responseTokens"]] as const) {
        const send = transport.send.bind(transport);
        transport.send = (message, options) => {
          if (active) row[field] += countTokens(JSON.stringify(message));
          return send(message, options);
        };
      }
      const pieces: string[] = [];
      const chosen = new Set<string>();
      let outlineHash = "";
      try {
        await Promise.all([server.connect(s), client.connect(c)]);
        async function call(name: string, args: Record<string, unknown>) {
          active = true;
          row.calls++;
          try {
            const result = await client.callTool({ name, arguments: { url, ...args } });
            if (!Array.isArray(result.content) || result.content[0]?.type !== "text" || result.isError)
              throw new Error(JSON.stringify(result));
            const text = result.content[0].text;
            row.responseTextTokens += countTokens(text);
            return JSON.parse(text);
          } finally { active = false; }
        }
        async function outline(limit: number, offset = 0) {
          const result = await call("inspect_outline", { query: question, maxSections: limit, offset,
            ...(outlineHash ? { snapshotHash: outlineHash } : {}) });
          outlineHash = result.snapshotHash;
          return result.sections as { id: string; heading: string; tokenCount: number }[];
        }
        async function read(ids: string[], maxTokens?: number) {
          const newIds = ids.filter(id => !chosen.has(id));
          if (!newIds.length) return "";
          for (const id of newIds) chosen.add(id);
          const result = await call("read_sections", { snapshotHash: outlineHash, sectionIds: newIds,
            ...(maxTokens === undefined ? {} : { maxTokens }) });
          const text = result.sections as string;
          row.deliveredTokens += result.receipt.deliveredTokens;
          pieces.push(text);
          row.sectionCount = chosen.size;
          return text;
        }
        function sufficient(text: string) {
          const normalized = normalize(text);
          return criteria.every(group => group.some(term => normalized.includes(normalize(term))));
        }
        const budget = strategy === "budget-1000" ? 1000 : strategy === "budget-2000" ? 2000 : null;
        const first = await outline(budget ? 8 : strategy === "fixed-4" ? 4 : strategy === "fixed-3" ? 3 : 2);
        await read(first.map(s => s.id), budget ?? undefined);
        if (strategy === "adaptive" && !sufficient(pieces.join("\n\n"))) {
          let offset = first.length;
          while (offset < 8 && !sufficient(pieces.join("\n\n"))) {
            const next = await outline(2, offset);
            if (!next.length) break;
            await read(next.map(s => s.id));
            offset += next.length;
          }
        }
        const delivered = pieces.join("\n\n");
        row.referenceCuePresent = rendered(delivered).includes(normalize(cue));
        if (block?.text) row.deliveredBlockPresent = renderedVisible(delivered).includes(block.text);
        const deliveredNormalized = normalize(delivered);
        row.rubricComplete = criteria.every(group => group.some(term => deliveredNormalized.includes(normalize(term))));
        // The raw-source validator verifies the cue; extraction loss is measured, not fatal.
        if (question.includes(cue)) throw new Error(`Question leaks answer cue: ${i}`);
      } finally {
        await client.close();
        await server.close();
      }
    }
    output.push(...pageRows);
    console.log(JSON.stringify({     id: pageRows[0].id, results: pageRows.map(r => ({
      strategy: r.strategy, extractionCue: r.extractionCuePresent, sectionCue: r.sectionCuePresent,
      referenceCue: r.referenceCuePresent, rubric: r.rubricComplete,
      sections: r.sectionCount, calls: r.calls, tokens: r.requestTokens + r.responseTokens,
      fullMarkdown: r.directMarkdownTokens,
    })) }));
  }
  const summary = (compareBudgets ? strategies : ["fixed-2", "fixed-4", "adaptive"] as const).map(strategy => {
    const rows = output.filter(r => r.strategy === strategy);
    return {
      strategy, questions: rows.length, referenceCuePresent: rows.filter(r => r.referenceCuePresent).length,
      extractionCuePresent: rows.filter(r => r.extractionCuePresent).length,
      sectionCuePresent: rows.filter(r => r.sectionCuePresent).length,
      extractionRubricComplete: rows.filter(r => r.extractionRubricComplete).length,
      rubricComplete: rows.filter(r => r.rubricComplete).length,
      blockScorable: rows.filter(r => r.blockScorable).length,
      fullMarkdownBlockPresent: rows.filter(r => r.fullMarkdownBlockPresent).length,
      sectionBlockPresent: rows.filter(r => r.sectionBlockPresent).length,
      deliveredBlockPresent: rows.filter(r => r.deliveredBlockPresent).length,
      averageSections: Number((rows.reduce((n, r) => n + r.sectionCount, 0) / rows.length).toFixed(2)),
      totalRoundTripTokens: rows.reduce((n, r) => n + r.requestTokens + r.responseTokens, 0),
      directMarkdownTokens: rows.reduce((n, r) => n + r.directMarkdownTokens, 0),
      savingsPctVsFullMarkdown: Number((100 * (1 - rows.reduce((n, r) => n + r.requestTokens + r.responseTokens, 0)
        / rows.reduce((n, r) => n + r.directMarkdownTokens, 0))).toFixed(1)),
      moreTokensThanDirect: rows.filter(r => r.requestTokens + r.responseTokens > r.directMarkdownTokens).length,
      payloadOverBudget: strategy === "budget-1000" || strategy === "budget-2000"
        ? rows.filter(r => r.deliveredTokens > (strategy === "budget-1000" ? 1000 : 2000)).length : null,
    };
  });
  const implementationHashes: Record<string, string> = {};
  for (const file of ["src/core/analyzer.ts", "src/mcp/server.ts", "scripts/compare-read-strategies.ts", "scripts/evidence-block.ts",
    "scripts/fresh-questions.ts", "scripts/holdout-questions.ts"])
    implementationHashes[file] = hash(await readFile(file, "utf8"));
  const resultPath = compareBudgets ? "read-strategy-budget-results.json" : scoreBlocks ? "read-strategy-block-results.json"
    : isPilot ? "read-strategy-pilot-results.json" : "read-strategy-results.json";
  await writeFile(resultPath, JSON.stringify({
    generatedAt: new Date().toISOString(), nodeVersion: process.version, implementationHashes, sourcePageHashes,
    validationHash: validation ? hash(await readFile("holdout-label-validation.json", "utf8")) : undefined,
    blockValidationHash: blockValidation ? hash(await readFile("pilot-block-validation.json", "utf8")) : undefined,
    questionHash: hash(JSON.stringify(questionSet)), summary, rows: output,
    methodology: "Same fetched snapshots; actual MCP tools/call JSON-RPC request and response tokens counted with o200k_base. Fixed strategies read the highest ranked sections. Budget strategies ask the MCP server to cap the exact serialized sections payload (including JSON wrapping in JSON mode) at 1000 or 2000 tokens and record omitted section IDs; the cap excludes outline, RPC envelope, receipt and provider framing. Adaptive uses answer terms as an oracle unavailable in production. Cue and rubric counts are literal checks, not semantic answer grading. For --blocks, the shortest source p/dd/li/dt containing both cue and all answer terms is selected before scoring; complete contiguous rendered block is required. Null means unscorable, never pass. This set has been inspected and is now a development pilot, not a fresh holdout. Direct baseline uses full extracted Markdown tokens.",
  }, null, 2) + "\n");
  console.table(summary);
}

main().catch(error => { console.error(error); process.exitCode = 1; });
