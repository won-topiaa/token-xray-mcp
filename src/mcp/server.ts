#!/usr/bin/env node
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import pricing from "../../config/pricing.json" with { type: "json" };
import { analyze, countTokens, type XRayReport } from "../core/analyzer.js";

function search(report: XRayReport, term: string) {
  if (!term) return report.sections;
  const literal = [
    ...report.sections.filter(s => s.heading.toLowerCase().includes(term)),
    ...report.sections.filter(s => !s.heading.toLowerCase().includes(term) && s.markdown.toLowerCase().includes(term)),
  ];
  if (literal.length) return literal;
  // Natural-language fallback: rare question terms distinguish sections better than page-wide terms.
  const terms = [...new Set(term.match(/[\p{L}\p{N}_]+/gu) ?? [])].filter(word =>
    word.length > 1 && !/^(?:a|an|in|of|if|to|is|it|the|on|and|or|for|by|as|at|be|what|when|where|why|which|how|do|does|with|are|can|that|from)$/.test(word));
  const scores = report.sections.map(section => ({ section, title: section.heading.toLowerCase(),
    body: section.markdown.toLowerCase(), score: 0 }));
  for (const word of terms) {
    const hits = scores.filter(s => s.body.includes(word) || s.title.includes(word));
    const weight = Math.log(1 + scores.length / (1 + hits.length));
    for (const hit of hits) hit.score += weight * (hit.title.includes(word) ? 2 : 1);
    // The top-level page introduction often defines the named API and its limits.
    const intro = scores.find(s => s.section.level === 1 && s.title.includes(word));
    if (intro && report.title.toLowerCase().includes(word)) intro.score += 2 * weight;
  }
  return scores.filter(s => s.score > 0).sort((a, b) => b.score - a.score).map(s => s.section);
}

function outlineFor(report: XRayReport, offset: number, limit: number | undefined, query: string) {
  const term = query.trim().toLowerCase();
  const matches = search(report, term);
  if (offset > matches.length) throw new Error("Offset exceeds matching section count");
  const page = {
    title: report.title,
    rawTokens: report.rawTokens,
    markdownTokens: report.markdownTokens,
    snapshotHash: report.snapshotHash,
    totalSections: report.sections.length,
    matchedSections: matches.length,
    nextOffset: null as number | null,
    sections: [] as { id: string; heading: string; tokenCount: number }[],
    partial: report.partial,
  };
  for (const { id, heading, tokenCount } of matches.slice(offset, offset + (limit ?? 40))) {
    page.sections.push({ id, heading, tokenCount });
    const next = offset + page.sections.length;
    page.nextOffset = next < matches.length ? next : null;
    if (!limit && page.sections.length > 1 && countTokens(JSON.stringify(page)) > 150) {
      page.sections.pop();
      page.nextOffset = next - 1;
      break;
    }
  }
  return page;
}

export function createServer(analyzePage = analyze) {
  const server = new McpServer({ name: "token-xray-mcp", version: "1.0.0" });
  let latest: { url: string; report: XRayReport } | undefined;
  async function snapshot(url: string, hash?: string) {
    if (hash && latest?.url === url && latest.report.snapshotHash === hash) return latest.report;
    const report = await analyzePage(url);
    if (hash && hash !== report.snapshotHash) throw new Error("Page changed; inspect the outline again");
    latest = { url, report };
    return report;
  }

  server.tool(
    "inspect_outline",
    "List headings. Follow nextOffset or search by phrase/question (literal matches first, otherwise ranked by terms); reuse snapshotHash for paging and reading.",
    { url: z.string().describe("HTTP(S) URL or raw HTML"), maxSections: z.number().int().positive().max(250).optional(),
      offset: z.number().int().nonnegative().default(0), query: z.string().default(""), snapshotHash: z.string().optional() },
    async ({ url, maxSections, offset, query, snapshotHash }) => {
      const report = await snapshot(url, snapshotHash);
      return {
        content: [{ type: "text", text: JSON.stringify(outlineFor(report, offset, maxSections, query)) }],
      };
    },
  );

  server.tool(
    "read_sections",
    "Read only selected page sections and include token savings.",
    {
      url: z.string().describe("HTTP(S) URL or raw HTML"),
      sectionIds: z.array(z.string()).min(1).describe("Section IDs from inspect_outline"),
      snapshotHash: z.string().optional(),
      mode: z.enum(["markdown", "json"]).default("markdown"),
    },
    async ({ url, sectionIds, mode, snapshotHash }) => {
      const report = await snapshot(url, snapshotHash);
      const selected = [...new Set(sectionIds)].map(id => {
        const section = report.sections.find(s => s.id === id);
        if (!section) throw new Error(`Unknown section ID: ${id}`);
        return section;
      });
      const sections = mode === "markdown" ? selected.map(s => s.markdown).join("\n\n")
        : selected.map(({ id, heading, markdown }) => ({ id, heading, markdown }));
      const deliveredTokens = countTokens(typeof sections === "string" ? sections : JSON.stringify(sections));
      if (deliveredTokens > 8000) throw new Error("Selection exceeds 8000-token budget");

      const pct = (saved: number, base: number) => base === 0 ? 0 : Number((((base - saved) / base) * 100).toFixed(2));
      const savedMarkdownTokens = report.markdownTokens - deliveredTokens;
      const receipt = {
        url: report.url,
        snapshotHash: report.snapshotHash,
        rawTokens: report.rawTokens,
        fullMarkdownTokens: report.markdownTokens,
        deliveredTokens,
        savedVsRawPct: pct(deliveredTokens, report.rawTokens),
        savedVsMarkdownPct: pct(deliveredTokens, report.markdownTokens),
        estUsdSaved: Number((savedMarkdownTokens / 1_000_000 * pricing.pricePerMillionInputTokens).toFixed(6)),
        model: pricing.model,
        reason: `${selected.length} of ${report.sections.length} sections requested; scripts ${report.buckets[0].pctOfRaw}%, chrome ${report.buckets[1].pctOfRaw}%${report.partial ? "; extraction partial" : ""}`,
      };

      const text = JSON.stringify({ sections, receipt });
      return { content: [{ type: "text", text }], _meta: { responseTextTokens: countTokens(text) } };
    },
  );

  return server;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const server = createServer();
  await server.connect(new StdioServerTransport());
}
