import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { JSDOM } from "jsdom";
import { Readability } from "@mozilla/readability";
import TurndownService from "turndown";
import { gfm } from "turndown-plugin-gfm";
import { marked } from "marked";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { analyzeFetched, countTokens, fetchHtml } from "../src/core/analyzer.js";
import { createServer } from "../src/mcp/server.js";
import { transferQuestions } from "./transfer-questions.js";
import { freshQuestions } from "./fresh-questions.js";

// Partition whole documents before collecting labels or inspecting retrieval outputs.
const dev = ["general", "library", "windows", "gui", "extending", "installed"];
const heldout = ["programming", "design"];
const manifestPath = "docs-eval-labels.json";
const hash = (s: string) => createHash("sha256").update(s).digest("hex");
const normalize = (s: string) => s.normalize("NFC").replace(/\s+/g, " ").trim();
type Label = { id: string; question: string; evidenceHash?: string };
type Page = { url: string; split: string; labels: Label[] };
type Row = { url: string; split: string; id: string; retained: boolean; requestTokens: number;
  responseTokens: number; responseTextTokens: number; calls: number; baselineTokens: number;
  baselineRetained: boolean; error?: string };

function visible(node: Node): string {
  if (node.nodeType === 3) return node.textContent ?? "";
  const el = node as Element;
  if (el.tagName === "PRE") return ` CODE:${hash((el.textContent ?? "").replace(/\r\n/g, "\n").replace(/\n$/, ""))} `;
  const text = Array.from(node.childNodes, visible).join("");
  if (/^(TD|TH)$/.test(el.tagName)) return ` [cell] ${text} [/cell] `;
  return /^(P|DIV|SECTION|LI|DD|DT|UL|OL|BLOCKQUOTE|BR|TR|H[1-6])$/.test(el.tagName) ? ` ${text} ` : text;
}

function rendered(markdown: string) {
  return normalize(visible(JSDOM.fragment(marked.parse(markdown, { async: false }))));
}

function reference(html: string, url: string) {
  const dom = new JSDOM(html, { url });
  try {
    const doc = dom.window.document;
    const md = new TurndownService({ headingStyle: "atx", codeBlockStyle: "fenced", bulletListMarker: "-" });
    md.use(gfm);
    const answers = new Map<string, { question: string; evidence: string; visible: string }>();
    for (const section of doc.querySelectorAll("section[id]")) {
      if (section.querySelector("section")) continue;
      const heading = section.querySelector(":scope > :is(h2,h3)");
      if (!heading) continue;
      const copy = section.cloneNode(true) as Element;
      copy.querySelectorAll("a.headerlink").forEach(a => a.remove());
      const title = copy.querySelector(":scope > :is(h2,h3)")!;
      const question = normalize(title.textContent ?? "");
      if (!question.endsWith("?")) continue;
      title.remove();
      const evidence = normalize(md.turndown(copy.innerHTML));
      if (!evidence) throw new Error(`Missing reference answer: ${section.id}`);
      answers.set(section.id, { question, evidence, visible: normalize(visible(copy)) });
    }
    for (const [i, [sourceUrl, question, selector, cue]] of transferQuestions.entries()) {
      if (url !== sourceUrl) continue;
      const blocks = [...doc.querySelectorAll(selector)].filter(n => normalize(n.textContent ?? "").includes(cue));
      if (blocks.length === 1) answers.set(`transfer-${i}`, { question, evidence: cue, visible: normalize(visible(blocks[0])) });
    }
    for (const [i, [sourceUrl, question, selector, cue]] of freshQuestions.entries()) {
      if (url !== sourceUrl) continue;
      const blocks = [...doc.querySelectorAll(selector)].filter(n => normalize(n.textContent ?? "").includes(cue));
      if (blocks.length === 1) answers.set(`fresh-${i}`, { question, evidence: cue, visible: normalize(visible(blocks[0])) });
    }
    const article = new Readability(doc, { charThreshold: 20 }).parse();
    return { answers, baseline: md.turndown(article?.content ?? "") };
  } finally { dom.window.close(); }
}

async function freeze() {
  const pages: Page[] = [];
  for (const slug of [...dev, ...heldout]) {
    const url = `https://docs.python.org/3.14/faq/${slug}.html`;
    const fetched = await fetchHtml(url);
    const labels = [...reference(fetched.html, url).answers].map(([id, { question, evidence }]) =>
      ({ id, question, evidenceHash: hash(evidence) }));
    if (!labels.length || fetched.partial) throw new Error(`Incomplete reference: ${url}`);
    pages.push({ url, split: dev.includes(slug) ? "dev" : "heldout", labels });
  }
  if (pages.flatMap(p => p.labels).length < 100) throw new Error("Insufficient reference questions");
  await writeFile(manifestPath, JSON.stringify(pages, null, 2) + "\n", { flag: "wx" });
}

async function evaluate(pages: Page[]) {
  const rows: Row[] = [];
  const sources: Record<string, string> = {};
  for (const { url, split, labels } of pages) {
    const blank = (id: string): Row => ({ id, url, split, calls: 0, retained: false, baselineRetained: false,
      requestTokens: 0, responseTokens: 0, responseTextTokens: 0, baselineTokens: 0 });
    try {
      const fetched = await fetchHtml(url);
      if (fetched.partial) throw new Error("Partial source");
      sources[url] = hash(fetched.html);
      const { answers, baseline } = reference(fetched.html, url);
      const baselineTokens = countTokens(baseline);
      const normalizedBaseline = rendered(baseline);
      // Replay one fetched URL snapshot per page for both systems, without sending HTML as an argument.
      const report = analyzeFetched(fetched);
      const server = createServer(async input => {
        if (input !== url) throw new Error("Snapshot URL mismatch");
        return report;
      });
      const client = new Client({ name: "docs-eval", version: "1" });
      const [c, s] = InMemoryTransport.createLinkedPair();
      let active: Row | undefined;
      for (const [transport, field] of [[c, "requestTokens"], [s, "responseTokens"]] as const) {
        const send = transport.send.bind(transport);
        transport.send = (message, options) => {
          if (active) active[field] += countTokens(JSON.stringify(message));
          return send(message, options);
        };
      }
      try {
        await Promise.all([client.connect(c), server.connect(s)]);
        for (const label of labels) {
          const row = blank(label.id);
          rows.push(row);
          active = row;
          async function call(name: string, args: Record<string, unknown>) {
            row.calls++;
            const result = await client.callTool({ name, arguments: { url, ...args } });
            if (!Array.isArray(result.content) || result.content[0]?.type !== "text") throw new Error("Missing MCP text");
            const text = result.content[0].text;
            row.responseTextTokens += countTokens(text);
            if (result.isError) throw new Error(text);
            return JSON.parse(text);
          }
          try {
            row.baselineTokens = baselineTokens;
            const answer = answers.get(label.id);
            if (!answer || !answer.visible || (label.evidenceHash && hash(answer.evidence) !== label.evidenceHash))
              throw new Error("Reference block missing, ambiguous or changed");
            row.baselineRetained = normalizedBaseline.includes(answer.visible);
            // Selector receives only the question, never the source ID, answer or heading labels.
            let page = await call("inspect_outline", { query: label.question, ...(["transfer", "fresh"].includes(split) ? { maxSections: 2 } : {}) });
            const ids: string[] = [];
            while (true) {
              if (split === "transfer" || split === "fresh") {
                ids.push(...page.sections.map((v: { id: string }) => v.id));
                break;
              }
              ids.push(...page.sections.filter((v: { heading: string }) =>
                normalize(v.heading.replace(/ \(\d+\/\d+\)$/, "")) === label.question).map((v: { id: string }) => v.id));
              if (page.nextOffset === null) break;
              page = await call("inspect_outline", { query: label.question, snapshotHash: page.snapshotHash, offset: page.nextOffset });
            }
            if (!ids.length) throw new Error("Question not found in matching headings");
            const read = await call("read_sections", { snapshotHash: page.snapshotHash, sectionIds: ids });
            if (read.receipt.deliveredTokens !== countTokens(read.sections)) throw new Error("Receipt mismatch");
            row.retained = rendered(read.sections).includes(answer.visible);
          } catch (e) { row.error = String(e); }
          active = undefined;
        }
      } finally { await client.close(); await server.close(); }
    } catch (e) {
      for (const label of labels) if (!rows.some(r => r.url === url && r.id === label.id))
        rows.push({ ...blank(label.id), error: String(e) });
    }
  }
  const summary = [...new Set(pages.map(p => p.split))].map(split => {
    const cases = rows.filter(r => r.split === split);
    const retained = cases.filter(r => r.retained && r.baselineRetained);
    const wire = retained.reduce((n, r) => n + r.requestTokens + r.responseTokens, 0);
    const full = retained.reduce((n, r) => n + r.baselineTokens, 0);
    return { split, questions: cases.length, retained: cases.filter(r => r.retained).length,
      baselineRetained: cases.filter(r => r.baselineRetained).length, bothRetained: retained.length,
      errors: cases.filter(r => r.error).length, matchedWireTokens: wire, matchedBaselineTokens: full,
      increasedCost: retained.filter(r => r.requestTokens + r.responseTokens > r.baselineTokens).length };
  });
  const output = process.argv.includes("--fresh") ? "docs-eval-fresh.json" : process.argv.includes("--dev") ? "docs-eval-dev.json" : "docs-eval-regression.json";
  const files = ["src/core/analyzer.ts", "src/core/tokens.ts", "src/mcp/server.ts", "scripts/docs-eval.ts",
    "scripts/transfer-questions.ts", "scripts/fresh-questions.ts", "package-lock.json"];
  const sourceHashes: Record<string, string> = {};
  for (const file of files) sourceHashes[file] = hash(await readFile(file, "utf8"));
  await writeFile(output, JSON.stringify({ generatedAt: new Date().toISOString(),
    nodeVersion: process.version, sourceHashes,
    manifestHash: hash(await readFile(manifestPath, "utf8")), transferHash: hash(JSON.stringify(transferQuestions)),
    freshHash: hash(JSON.stringify(freshQuestions)),
    sources, summary, rows }, null, 2) + "\n");
  console.table(summary);
}

if (process.argv.includes("--freeze")) await freeze();
else {
  const pages: Page[] = JSON.parse(await readFile(manifestPath, "utf8"));
  for (const [i, [url, question]] of transferQuestions.entries()) {
    let page = pages.find(p => p.url === url);
    if (!page) { page = { url, split: "transfer", labels: [] }; pages.push(page); }
    page.labels.push({ id: `transfer-${i}`, question });
  }
  for (const [i, [url, question]] of freshQuestions.entries()) {
    let page = pages.find(p => p.url === url);
    if (!page) { page = { url, split: "fresh", labels: [] }; pages.push(page); }
    page.labels.push({ id: `fresh-${i}`, question });
  }
  await evaluate(pages.filter(p => process.argv.includes("--fresh") ? p.split === "fresh" :
    process.argv.includes("--dev") ? p.split === "dev" : p.split !== "fresh"));
}
