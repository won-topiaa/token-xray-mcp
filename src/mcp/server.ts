#!/usr/bin/env node
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import pricing from "../../config/pricing.json" with { type: "json" };
import { analyze, countTokens, type XRayReport } from "../core/analyzer.js";

function outlineFor(report: XRayReport, maxSections = 40) {
  const sections = report.sections.slice(0, maxSections).map(section => ({
    id: section.id,
    heading: section.heading,
    tokenCount: section.tokenCount,
  }));
  return {
    title: report.title,
    rawTokens: report.rawTokens,
    markdownTokens: report.markdownTokens,
    sections,
    partial: report.partial,
  };
}

export function createServer() {
  const server = new McpServer({ name: "token-xray-mcp", version: "1.0.0" });

  server.tool(
    "inspect_outline",
    "Analyze a URL or raw HTML and return a cheap page outline.",
    { url: z.string().describe("HTTP(S) URL or raw HTML"), maxSections: z.number().int().positive().optional() },
    async ({ url, maxSections }) => {
      const report = await analyze(url);
      return {
        content: [{ type: "text", text: JSON.stringify(outlineFor(report, maxSections), null, 2) }],
      };
    },
  );

  server.tool(
    "read_sections",
    "Read only selected page sections and include token savings.",
    {
      url: z.string().describe("HTTP(S) URL or raw HTML"),
      sectionIds: z.array(z.string()).describe("Section IDs from inspect_outline"),
      mode: z.enum(["markdown", "json"]).default("markdown"),
    },
    async ({ url, sectionIds, mode }) => {
      const report = await analyze(url);
      const selected = report.sections.filter(section => sectionIds.includes(section.id));
      if (selected.length === 0) {
        return {
          content: [{ type: "text", text: JSON.stringify({ error: "Unknown sectionIds", outline: outlineFor(report) }) }],
        };
      }

      const deliveredTokens = selected.reduce((sum, section) => sum + countTokens(mode === "json"
        ? JSON.stringify({ id: section.id, heading: section.heading, markdown: section.markdown })
        : section.markdown), 0);
      const directFullPage = report.markdownTokens < 600 || deliveredTokens >= report.markdownTokens;
      const effectiveDeliveredTokens = directFullPage ? report.markdownTokens : deliveredTokens;
      if (effectiveDeliveredTokens > 8000) {
        return {
          content: [{ type: "text", text: JSON.stringify({ error: "Selection exceeds 8000-token budget", outline: outlineFor(report) }) }],
        };
      }

      const pct = (saved: number, base: number) => base === 0 ? 0 : Number((((base - saved) / base) * 100).toFixed(2));
      const savedMarkdownTokens = report.markdownTokens - effectiveDeliveredTokens;
      const receipt = {
        url: report.url,
        snapshotHash: report.snapshotHash,
        rawTokens: report.rawTokens,
        fullMarkdownTokens: report.markdownTokens,
        deliveredTokens: effectiveDeliveredTokens,
        savedVsRawPct: pct(effectiveDeliveredTokens, report.rawTokens),
        savedVsMarkdownPct: pct(effectiveDeliveredTokens, report.markdownTokens),
        estUsdSaved: Number((Math.max(savedMarkdownTokens, 0) / 1_000_000 * pricing.pricePerMillionInputTokens).toFixed(6)),
        model: pricing.model,
        reason: `${selected.length} of ${report.sections.length} sections requested; scripts ${report.buckets[0].pctOfRaw}%, chrome ${report.buckets[1].pctOfRaw}%${report.partial ? "; extraction partial" : ""}`,
      };

      const deliveredSections = directFullPage ? report.sections : selected;
      const sections = deliveredSections.map(({ id, heading, markdown }) => mode === "json"
        ? { id, heading, markdown }
        : { id, heading, markdown });
      const payload = mode === "json"
        ? { sections, receipt }
        : { sections: sections.map(section => `## ${section.heading}\n\n${section.markdown}`).join("\n\n"), receipt };
      return { content: [{ type: "text", text: JSON.stringify(payload, null, 2) }] };
    },
  );

  return server;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const server = createServer();
  await server.connect(new StdioServerTransport());
}
