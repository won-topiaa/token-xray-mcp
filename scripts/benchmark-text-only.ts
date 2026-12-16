import { readFile, writeFile } from "node:fs/promises";
import { JSDOM } from "jsdom";
import { marked } from "marked";
import { analyzeFetched, type FetchResult } from "../src/core/analyzer.js";
import { containsQuote, sourceText } from "./answer-model.js";
import { sha256 } from "./evidence-block.js";
import { connectMeter } from "./meter-mcp-read.js";

type Question = { id: string; question: string; quotes: string[] };
type Page = { url: string; family: string; fetched: FetchResult; hash: string; questions: Question[] };
type DocumentResult = {
  url: string; family: string; imageLinks: number; raw: number; fullBefore: number; fullAfter: number;
  partialBefore: boolean; partialAfter: boolean;
};
const sum = (values: number[]) => values.reduce((total, n) => total + n, 0);

function visibleText(markdown: string) {
  return sourceText(marked.parse(markdown, { async: false }));
}

function check(text: string, question: Question) {
  return question.quotes.filter(quote => containsQuote(text, quote)).length;
}

async function main(input: string, output: string) {
  const { pages } = JSON.parse(await readFile(input, "utf8")) as { pages: Page[] };
  const documents: DocumentResult[] = [];
  const questions = [];
  for (const { url, family, fetched, hash, questions: cases } of pages) {
    if (fetched.partial || hash !== sha256(fetched.html)) throw new Error(`Invalid snapshot: ${url}`);
    const source = sourceText(fetched.html);
    for (const question of cases) {
      if (check(source, question) !== question.quotes.length) throw new Error(`Unresolved quote: ${question.id}`);
    }
    const legacy = analyzeFetched(fetched, { includeImageLinks: true });
    const text = analyzeFetched(fetched);
    if (legacy.rawTokens !== text.rawTokens) throw new Error(`The raw baseline changed: ${url}`);
    const originalFull = visibleText(legacy.markdown);
    const textOnlyFull = visibleText(text.markdown);
    const dom = new JSDOM(marked.parse(legacy.markdown, { async: false }));
    const imageLinks = dom.window.document.querySelectorAll("img").length;
    dom.window.close();
    documents.push({ url, family, imageLinks, raw: text.rawTokens,
      fullBefore: legacy.markdownTokens, fullAfter: text.markdownTokens,
      partialBefore: legacy.partial, partialAfter: text.partial });
    const before = await connectMeter(legacy);
    const after = await connectMeter(text);
    try {
      for (const question of cases) {
        const { id, question: query, quotes } = question;
        const original = await before.oneStep(url, query);
        const noImages = await after.oneStep(url, query);
        const cost = (read: typeof original) => read.read.request + read.read.response;
        questions.push({ id, url, family, requiredQuotes: quotes.length,
          fullBefore: check(originalFull, question), fullAfter: check(textOnlyFull, question),
          selectedBefore: check(visibleText(original.text), question),
          selectedAfter: check(visibleText(noImages.text), question),
          rpcBefore: cost(original), rpcAfter: cost(noImages) });
      }
    } finally { await Promise.all([before.close(), after.close()]); }
  }
  const answerable = questions.filter(q => q.requiredQuotes > 0);
  const total = (key: "fullBefore" | "fullAfter") => sum(documents.map(doc => doc[key]));
  const retained = (key: "fullBefore" | "fullAfter" | "selectedBefore" | "selectedAfter") =>
    answerable.filter(q => q[key] === q.requiredQuotes).length;
  const summary = {
    documents: documents.length, illustrated: documents.filter(doc => doc.imageLinks > 0).length,
    changedDocuments: documents.filter(doc => doc.fullBefore !== doc.fullAfter).length,
    imageLinksBefore: sum(documents.map(doc => doc.imageLinks)),
    rawTokens: sum(documents.map(doc => doc.raw)),
    fullBefore: total("fullBefore"), fullAfter: total("fullAfter"),
    questions: questions.length, answerable: answerable.length,
    rpcBefore: sum(questions.map(q => q.rpcBefore)), rpcAfter: sum(questions.map(q => q.rpcAfter)),
    fullEvidenceBefore: retained("fullBefore"), fullEvidenceAfter: retained("fullAfter"),
    selectedEvidenceBefore: retained("selectedBefore"), selectedEvidenceAfter: retained("selectedAfter"),
    newlyMissingFullEvidence: answerable.filter(q => q.fullAfter < q.fullBefore).map(q => q.id),
    newlyPartialDocuments: documents.filter(doc => doc.partialAfter && !doc.partialBefore).map(doc => doc.url),
  };
  await writeFile(output, JSON.stringify({ summary, documents, questions }, null, 2) + "\n", { flag: "wx" });
  console.log(JSON.stringify(summary, null, 2));
}

const [, , input, output] = process.argv;
if (!input || !output) {
  console.error("Usage: benchmark:text-only -- <frozen-pages.json> <output.json>");
  process.exitCode = 1;
} else {
  main(input, output).catch(error => { console.error(error); process.exitCode = 1; });
}
