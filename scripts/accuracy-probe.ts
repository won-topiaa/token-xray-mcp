import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { JSDOM } from "jsdom";
import { Readability } from "@mozilla/readability";
import TurndownService from "turndown";
import { gfm } from "turndown-plugin-gfm";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createServer } from "../src/mcp/server.js";
import { countTokens, fetchHtml } from "../src/core/analyzer.js";

// Questions and small evidence anchors were chosen from source pages before running the probe.
const cases = [
  { id: "mdn-404", sector: "docs", url: "https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Status/404", question: "What status is recommended when a resource is permanently removed?", anchors: ["permanently removed", "410"], headings: ["Summary / Intro", "404 Not Found"] },
  { id: "mdn-429", sector: "docs", url: "https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Status/429", question: "Which header can say how long to wait before retrying?", anchors: ["Retry-After", "wait"], headings: ["Summary / Intro", "429 Too Many Requests"] },
  { id: "mdn-map", sector: "docs", url: "https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Array/map", question: "Does map invoke the callback for empty slots?", anchors: ["not invoked", "empty slots"], headings: ["Description"] },
  { id: "mdn-map-purpose", sector: "docs", url: "https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Array/map", question: "What does map create and which elements does it process?", anchors: ["creates a new array", "every element"], headings: ["Summary / Intro", "Description"] },
  { id: "mdn-filter", sector: "docs", url: "https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Array/filter", question: "What is returned when nothing passes the filter?", anchors: ["no elements pass", "empty array"], headings: ["Return value"] },
  { id: "mdn-post", sector: "docs", url: "https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Methods/POST", question: "Why are repeated POST requests different from PUT?", anchors: ["PUT", "idempotent", "additional effects"], headings: ["Summary / Intro", "POST request method"] },
  { id: "mdn-promise", sector: "docs", url: "https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Promise/all", question: "What happens when an input promise rejects?", anchors: ["rejection reason", "first"], headings: ["Return value", "Description"] },
  { id: "react-state", sector: "docs", url: "https://react.dev/reference/react/useState", question: "What two values does useState return?", anchors: ["current state", "set function"], headings: ["useState(initialState)", "useState"] },
  { id: "react-effect", sector: "docs", url: "https://react.dev/reference/react/useEffect", question: "How are cleanup and setup ordered when dependencies change?", anchors: ["cleanup function", "old values", "new values"], headings: ["useEffect(setup, dependencies?)", "useEffect"] },
  { id: "aws-s3", sector: "docs", url: "https://docs.aws.amazon.com/AmazonS3/latest/userguide/Welcome.html", question: "What does S3 Object Lock prevent?", anchors: ["Object Lock", "deleted or overwritten"], headings: ["Storage management"] },
  { id: "aws-lambda", sector: "docs", url: "https://docs.aws.amazon.com/lambda/latest/dg/gettingstarted-limits.html", question: "What is the standard Lambda function timeout?", anchors: ["Function timeout", "1,800 seconds", "30 minutes"], headings: ["Function configuration, deployment, and execution — Table", "Function configuration, deployment, and execution"] },
  { id: "aws-iam", sector: "docs", url: "https://docs.aws.amazon.com/IAM/latest/UserGuide/introduction.html", question: "What access does the AWS account root user have?", anchors: ["root user", "complete access"], headings: ["Identities"] },
  { id: "apple-spec", sector: "product", url: "https://www.apple.com/iphone-16/specs/", question: "What is the water resistance depth and duration of the iPhone 16?", anchors: ["IP68", "6 meters", "30 minutes"], headings: ["Splash, Water, and Dust Resistant", "iPhone 16 Technical Specifications", "Summary / Intro"] },
  { id: "apple-weight", sector: "product", url: "https://www.apple.com/iphone-16/specs/", question: "How much does the iPhone 16 weigh?", anchors: ["Weight", "170 grams"], headings: ["Size and Weight", "iPhone 16 Technical Specifications", "Summary / Intro"] },
  { id: "bbc-truce", sector: "news", url: "https://www.bbc.com/news/articles/c6y80zv435k3o", question: "When does the trade truce expire?", anchors: ["trade truce", "10 January"], headings: ["A trade truce with an expiry date"] },
  { id: "bbc-exchange", sector: "news", url: "https://www.bbc.com/news/articles/cm4gn138dl9wo", question: "Where will the prisoner exchange take place?", anchors: ["exchange will take place", "Belarus"], headings: ["Summary / Intro", "Russia and Ukraine to swap 3,000 prisoners in largest exchange of war"] },
  { id: "bbc-ceasefire", sector: "news", url: "https://www.bbc.com/news/articles/ckq6e3jy6gv5o", question: "How long is each ceasefire period?", anchors: ["three", "48-hour"], headings: ["Summary / Intro", "Russia confirms Christmas and New Year ceasefires in Ukraine"] },
  { id: "uk-accounts", sector: "disclosure", url: "https://www.gov.uk/government/publications/companies-house-annual-report-and-accounts-2024-to-2025/companies-house-annual-report-and-accounts-2024-to-2025", question: "What period does the annual report cover?", anchors: ["1 April 2024", "31 March 2025"], headings: ["Summary / Intro", "Companies House annual report and accounts 2024 to 2025"] },
  { id: "uk-register", sector: "disclosure", url: "https://www.gov.uk/government/publications/companies-house-annual-report-and-accounts-2024-to-2025/companies-house-annual-report-and-accounts-2024-to-2025", question: "What was the UK register size at 31 March 2025?", anchors: ["register size", "5.43 million"], headings: ["Performance highlights 2024 to 2025"] },
  { id: "uk-audit", sector: "disclosure", url: "https://www.gov.uk/government/publications/companies-house-annual-report-and-accounts-2024-to-2025/companies-house-annual-report-and-accounts-2024-to-2025", question: "What assurance opinion did internal audit return?", anchors: ["HIA", "moderate", "assurance"], headings: ["GIAA audit opinion", "Governance statement"] },
  { id: "uk-accounts-prior", sector: "disclosure", url: "https://www.gov.uk/government/publications/companies-house-annual-report-and-accounts-2023-to-2024/companies-house-annual-report-and-accounts-2023-to-2024", question: "What period does the prior annual report cover?", anchors: ["1 April 2023", "31 March 2024"], headings: ["Summary / Intro", "Companies House annual report and accounts 2023 to 2024"] },
];

type Outline = { title: string; rawTokens: number; markdownTokens: number; partial: boolean; nextOffset: number | null; snapshotHash: string; sections: { id: string; heading: string; tokenCount: number }[] };
type ReadResult = { sections: string | { id: string; heading: string; markdown: string }[]; receipt: { deliveredTokens: number } };

function text(result: unknown): string {
  if (typeof result !== "object" || result === null || !("content" in result) || !Array.isArray(result.content) ||
      ("isError" in result && result.isError)) throw new Error("MCP tool returned an error");
  return result.content.map(part => {
    if (typeof part !== "object" || part === null || !("type" in part) || part.type !== "text" || !("text" in part) || typeof part.text !== "string") {
      throw new Error("Unexpected MCP content");
    }
    return part.text;
  }).join("\n");
}

function normalize(value: string): string {
  return value
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .normalize("NFKC").toLowerCase().replace(/[\p{P}\p{S}]+/gu, " ").replace(/\s+/g, " ").trim();
}

function normalizeHeading(value: string): string {
  return normalize(value.replace(/\s*\(\d+\/\d+\)\s*$/, ""));
}

function containsAnchors(value: string, anchors: string[]): boolean {
  const normalized = normalize(value);
  return anchors.every(anchor => normalized.includes(normalize(anchor)));
}

function independentBaseline(html: string, url: string): { markdown: string; source: string } {
  const dom = new JSDOM(html, { url });
  try {
    const sourceDom = dom.window.document.cloneNode(true) as Document;
    for (const element of sourceDom.querySelectorAll("script, style, noscript, template, svg")) element.remove();
    const source = sourceDom.body?.textContent ?? "";
    const article = new Readability(dom.window.document, { charThreshold: 20 }).parse();
    const turndown = new TurndownService({ headingStyle: "atx", codeBlockStyle: "fenced", bulletListMarker: "-" });
    turndown.use(gfm);
    return { markdown: turndown.turndown(article?.content ?? "").trim(), source };
  } finally {
    dom.window.close();
  }
}

async function main() {
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "accuracy-probe", version: "1.0.0" });
  const server = createServer();
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
  const results: object[] = [];
  const snapshots = new Map<string, {
    fetched: Awaited<ReturnType<typeof fetchHtml>>;
    baseline: ReturnType<typeof independentBaseline>;
    fetchedAt: string;
  }>();
  const jinaCases = new Set(["mdn-404", "aws-lambda", "apple-spec", "bbc-truce"]);
  const caseFilter = process.argv.find(arg => arg.startsWith("--id="))?.slice("--id=".length);
  try {
    for (const sample of cases) {
      if (caseFilter && sample.id !== caseFilter) continue;
      try {
        let snapshot = snapshots.get(sample.url);
        if (!snapshot) {
          const fetched = await fetchHtml(sample.url);
          snapshot = { fetched, baseline: independentBaseline(fetched.html, fetched.url), fetchedAt: new Date().toISOString() };
          snapshots.set(sample.url, snapshot);
        }
        const { fetched, baseline } = snapshot;
        const sourceHasEvidence = containsAnchors(baseline.source, sample.anchors);
        const baselineHasEvidence = containsAnchors(baseline.markdown, sample.anchors);
        const outlineText = text(await client.callTool({ name: "inspect_outline", arguments: { url: fetched.html, maxSections: 40 } }));
        const outline = JSON.parse(outlineText) as Outline;
        let outlineTokens = countTokens(outlineText);
        const match = (actual: string, expected: string) => normalizeHeading(actual.split(" — Table:")[0] +
          (actual.includes(" — Table:") ? " — Table" : "")) === normalizeHeading(expected);
        while (outline.nextOffset !== null && !sample.headings.every(h => outline.sections.some(s => match(s.heading, h)))) {
          const nextText = text(await client.callTool({ name: "inspect_outline", arguments: {
            url: fetched.html, maxSections: 40, offset: outline.nextOffset, snapshotHash: outline.snapshotHash,
          } }));
          const next = JSON.parse(nextText) as Outline;
          outlineTokens += countTokens(nextText);
          outline.sections.push(...next.sections);
          outline.nextOffset = next.nextOffset;
        }
        const chosen = sample.headings.flatMap(heading => {
          const section = outline.sections.find(item => match(item.heading, heading));
          return section ? [section] : [];
        }).filter((section, index, sections) => sections.findIndex(item => item.id === section.id) === index).slice(0, 2);

        let readText: string | null = null;
        let read: ReadResult | null = null;
        if (chosen.length) {
          readText = text(await client.callTool({
            name: "read_sections",
            arguments: { url: fetched.html, snapshotHash: outline.snapshotHash, sectionIds: chosen.map(section => section.id), mode: "markdown" },
          }));
          read = JSON.parse(readText) as ReadResult;
        }
        const delivered = typeof read?.sections === "string" ? read.sections : "";
        let jina: { status?: number; tokens?: number; hasEvidence?: boolean; error?: string } | null = null;
        if (process.argv.includes("--jina") && jinaCases.has(sample.id)) {
          try {
            const response = await fetch(`https://r.jina.ai/${sample.url}`, { signal: AbortSignal.timeout(20_000) });
            const body = await response.text();
            jina = response.ok
              ? { status: response.status, tokens: countTokens(body), hasEvidence: containsAnchors(body, sample.anchors) }
              : { status: response.status, error: "Jina request failed" };
          } catch (error) {
            jina = { error: error instanceof Error ? error.message : String(error) };
          }
        }
        const record = {
          ...sample,
          snapshotHash: createHash("sha256").update(fetched.html).digest("hex"),
          fetchedAt: snapshot.fetchedAt,
          sourceHasEvidence,
          sourceTruncated: fetched.partial,
          baselineHasEvidence,
          rawTokens: countTokens(fetched.html),
          baselineTokens: countTokens(baseline.markdown),
          outlineTokens,
          selectedHeadings: chosen.map(section => section.heading),
          outlineSectionCount: outline.sections.length,
          outlinePartial: outline.partial,
          readTokens: readText === null ? null : countTokens(readText),
          deliveredContentTokens: read === null ? null : countTokens(delivered),
          receiptDeliveredTokens: read?.receipt?.deliveredTokens ?? null,
          deliveredHasEvidence: read === null ? false : containsAnchors(delivered, sample.anchors),
          returnedUnrequestedSections: read === null ? null : outline.sections
            .filter(section => !chosen.some(item => normalize(item.heading) === normalize(section.heading)))
            .some(section => delivered.includes(`## ${section.heading}\n`)),
          twoStepTokens: readText === null ? null : outlineTokens + countTokens(readText),
          jina,
        };
        results.push(record);
        console.log(JSON.stringify({ id: record.id, sector: record.sector, source: record.sourceHasEvidence, baseline: record.baselineHasEvidence, selected: record.selectedHeadings, delivered: record.deliveredHasEvidence, full: record.baselineTokens, outline: record.outlineTokens, read: record.readTokens, reported: record.receiptDeliveredTokens, partial: record.outlinePartial, jina }));
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        results.push({ ...sample, error: message });
        console.log(JSON.stringify({ id: sample.id, sector: sample.sector, error: message }));
      }
    }
  } finally {
    await client.close();
    await server.close();
  }
  const output = process.argv.slice(2).find(arg => !arg.startsWith("--")) ?? "accuracy-probe-results.json";
  const files = ["src/core/analyzer.ts", "src/core/tokens.ts", "src/mcp/server.ts", "scripts/accuracy-probe.ts"]
    .filter(file => existsSync(file));
  const sourceHashes: Record<string, string> = {};
  for (const file of files) {
    sourceHashes[file] = createHash("sha256").update(await readFile(file)).digest("hex");
  }
  await writeFile(output, JSON.stringify({
    generatedAt: new Date().toISOString(),
    nodeVersion: process.version,
    sourceHashes,
    methodology: "Predetermined source-checked evidence anchors and heading choices; anchor co-occurrence is a proxy, not a semantic accuracy score. Full two-call MCP text token count excludes provider message framing; raw HTML snapshot reused for both calls; optional Jina baseline fetched separately; no answer generation or autonomous agent evaluated.",
    cases: results,
  }, null, 2) + "\n");
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
