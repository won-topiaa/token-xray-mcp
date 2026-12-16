import { readFile, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { analyzeFetched, countTokens, fetchHtml } from "../src/core/analyzer.js";
import { createServer } from "../src/mcp/server.js";
import { crossSiteQuestions } from "./cross-site-questions.js";
import { explicitSourceBlock, renderedVisible, sha256 } from "./evidence-block.js";

const hash = (text: string) => createHash("sha256").update(text).digest("hex");
const policies = [
  { name: "top-2", sections: 2 },
  { name: "top-3", sections: 3 },
  { name: "top-4", sections: 4 },
  { name: "top-5", sections: 5, maxTokens: 8000 },
  { name: "top-6", sections: 6, maxTokens: 8000 },
  { name: "budget-1000", sections: 8, maxTokens: 1000 },
  { name: "budget-2000", sections: 8, maxTokens: 2000 },
] as const;
type PolicyName = typeof policies[number]["name"];
type Row = {
  id: string; family: string; url: string; policy: PolicyName; sourceScorable: boolean;
  sourceCandidateCount: number; fullMarkdownBlockPresent: boolean; deliveredBlockPresent: boolean;
  sectionsReturned: number; deliveredTokens: number; calls: number; requestTokens: number;
  responseTokens: number; directMarkdownTokens: number; budgetExceeded: boolean; readError: string | null;
};

async function main() {
  const validationText = await readFile("cross-site-label-validation.json", "utf8");
  const validation = JSON.parse(validationText) as {
    questionHash: string;
    sourcePageHashes: Record<string, string>;
    labels: { id: string; blockHash: string | null; candidateCount: number }[];
  };
  if (validation.questionHash !== sha256(JSON.stringify(crossSiteQuestions))
    || validation.labels.length !== crossSiteQuestions.length)
    throw new Error("Frozen cross-site labels do not match question manifest");

  const rows: Row[] = [];
  const sourcePageHashes: Record<string, string> = {};
  const byPage = new Map<string, typeof crossSiteQuestions>();
  for (const q of crossSiteQuestions) byPage.set(q.url, [...(byPage.get(q.url) ?? []), q]);
  for (const [url, questions] of byPage) {
    const fetched = await fetchHtml(url);
    const sourceHash = hash(fetched.html);
    if (fetched.partial || sourceHash !== validation.sourcePageHashes[url])
      throw new Error(`Frozen source changed or became partial: ${url}`);
    sourcePageHashes[url] = sourceHash;
    const report = analyzeFetched(fetched);
    const server = createServer(async () => report);
    const client = new Client({ name: "cross-site-evaluation", version: "1" });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    let activeRow: Row | undefined;
    let active = false;
    for (const [transport, field] of [[clientTransport, "requestTokens"], [serverTransport, "responseTokens"]] as const) {
      const send = transport.send.bind(transport);
      transport.send = (message, options) => {
        if (active && activeRow) activeRow[field] += countTokens(JSON.stringify(message));
        return send(message, options);
      };
    }
    await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
    try {
      for (const question of questions) {
        const label = validation.labels.find(item => item.id === question.id);
        if (!label) throw new Error(`Missing frozen label: ${question.id}`);
        const block = explicitSourceBlock(fetched.html, question.selector, question.cue);
        if (label.blockHash !== block.hash || label.candidateCount !== block.candidateCount)
          throw new Error(`Frozen source block changed: ${question.id}`);
        const sourceScorable = !!block.text && block.candidateCount === 1;
        const fullMarkdownBlockPresent = sourceScorable && renderedVisible(report.markdown).includes(block.text!);

        for (const policy of policies) {
          const row: Row = {
            id: question.id, family: question.family, url, policy: policy.name,
            sourceScorable, sourceCandidateCount: label.candidateCount,
            fullMarkdownBlockPresent, deliveredBlockPresent: false,
            sectionsReturned: 0, deliveredTokens: 0, calls: 0,
            requestTokens: 0, responseTokens: 0, directMarkdownTokens: report.markdownTokens,
            budgetExceeded: false, readError: null,
          };
          activeRow = row;
          async function callTool(name: string, args: Record<string, unknown>) {
            active = true;
            row.calls++;
            try {
              const result = await client.callTool({ name, arguments: { url, ...args } });
              if (!Array.isArray(result.content) || result.content[0]?.type !== "text")
                throw new Error(JSON.stringify(result));
              if (result.isError) return { toolError: result.content[0].text };
              return JSON.parse(result.content[0].text);
            } finally { active = false; }
          }
          const outline = await callTool("inspect_outline", {
            query: question.question, maxSections: policy.sections,
          });
          if (outline.toolError) throw new Error(`Outline failed for ${question.id}: ${outline.toolError}`);
          const ids = (outline.sections as { id: string }[]).map(section => section.id);
          if (ids.length) {
            const result = await callTool("read_sections", {
              sectionIds: ids, snapshotHash: outline.snapshotHash,
              ...("maxTokens" in policy ? { maxTokens: policy.maxTokens } : {}),
            });
            if (result.toolError) row.readError = result.toolError;
            else {
              const markdown = result.sections as string;
              row.sectionsReturned = ids.length - (result.receipt.omittedSectionIds?.length ?? 0);
              row.deliveredTokens = result.receipt.deliveredTokens;
              row.budgetExceeded = "maxTokens" in policy && row.deliveredTokens > policy.maxTokens;
              row.deliveredBlockPresent = sourceScorable && renderedVisible(markdown).includes(block.text!);
            }
          }
          rows.push(row);
        }
      }
    } finally {
      await client.close();
      await server.close();
    }
    console.log(JSON.stringify({ url, questions: questions.length }));
  }

  const summary = policies.map(policy => {
    const selected = rows.filter(row => row.policy === policy.name);
    const scorable = selected.filter(row => row.sourceScorable);
    const fullMarkdown = selected.filter(row => row.fullMarkdownBlockPresent);
    const delivered = selected.filter(row => row.deliveredBlockPresent);
    const requestTokens = selected.reduce((total, row) => total + row.requestTokens, 0);
    const responseTokens = selected.reduce((total, row) => total + row.responseTokens, 0);
    const baseline = selected.reduce((total, row) => total + row.directMarkdownTokens, 0);
    const retainedAmongScorable = scorable.filter(row => row.deliveredBlockPresent).length;
    const familyRates = [...new Set(selected.map(row => row.family))].map(family => {
      const familyRows = selected.filter(row => row.family === family && row.sourceScorable);
      return familyRows.filter(row => row.deliveredBlockPresent).length / familyRows.length;
    });
    const retentionPct = scorable.length ? retainedAmongScorable / scorable.length : 0;
    const savingsPct = 1 - (requestTokens + responseTokens) / baseline;
    const readErrors = selected.filter(row => row.readError).length;
    const budgetExceeded = selected.filter(row => row.budgetExceeded).length;
    return {
      policy: policy.name, questions: selected.length,
      sourceScorable: scorable.length, unsupportedOrAmbiguous: selected.length - scorable.length,
      fullMarkdownBlockPresent: fullMarkdown.length,
      selectedBlockPresent: delivered.length,
      selectedBlockRetentionAmongScorable: scorable.length
        ? Number((100 * retainedAmongScorable / scorable.length).toFixed(1)) : null,
      selectedBlockRetentionAllQuestions: Number((100 * delivered.length / selected.length).toFixed(1)),
      totalRoundTripTokens: requestTokens + responseTokens, directMarkdownTokens: baseline,
      savingsPctVsFullMarkdown: Number((100 * (1 - (requestTokens + responseTokens) / baseline)).toFixed(1)),
      moreTokensThanFullMarkdown: selected.filter(row =>
        row.requestTokens + row.responseTokens > row.directMarkdownTokens).length,
      minimumFamilyRetentionPct: familyRates.length ? Number((100 * Math.min(...familyRates)).toFixed(1)) : null,
      budgetExceeded, readErrors,
      provisionalEvidenceGateAt95Pct: scorable.length > 0 && retentionPct >= 0.95
        && Math.min(...familyRates) >= 0.9 && savingsPct >= 0.3 && budgetExceeded === 0 && readErrors === 0,
    };
  });
  const implementationFiles = ["src/core/analyzer.ts", "src/mcp/server.ts", "scripts/evaluate-cross-site.ts",
    "scripts/cross-site-questions.ts", "scripts/evidence-block.ts"];
  const implementationHashes = Object.fromEntries(await Promise.all(implementationFiles.map(async file =>
    [file, hash(await readFile(file, "utf8"))])));
  const result = {
    generatedAt: new Date().toISOString(), nodeVersion: process.version,
    labelValidationHash: hash(validationText), questionHash: validation.questionHash,
    sourcePageHashes, implementationHashes, policies: summary, rows,
    methodology: "Frozen, manually authored questions and explicit CSS-selector/cue source blocks, validated before this retrieval run. Source blocks must resolve to one leaf DOM element; ambiguous or absent labels remain in the full denominator and are reported separately. Success means the entire normalized visible source block is contiguous in the exact MCP read_sections markdown response; this is evidence retention, not semantic answer correctness. Actual compact JSON-RPC tools/call request and response tokens are counted with o200k_base; initialization, model framing, reasoning, and generated answers are excluded. The direct baseline is this analyzer's full Markdown. Budget limits cap the exact read_sections sections payload, not outline, receipt, RPC overhead, or provider framing. The 95% threshold is a provisional retrieval-evidence gate only; it is not acceptance of 95% factual accuracy or readiness for physical control.",
  };
  const output = process.argv.includes("--final") ? "cross-site-final-results.json"
    : process.argv.includes("--expanded") ? "cross-site-expanded-results.json" : "cross-site-evaluation-results.json";
  await writeFile(output, JSON.stringify(result, null, 2) + "\n", { flag: "wx" });
  console.table(summary);
}

main().catch(error => { console.error(error); process.exitCode = 1; });
