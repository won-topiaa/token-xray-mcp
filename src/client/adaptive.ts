import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import type { CallToolRequest } from "@modelcontextprotocol/sdk/types.js";
import type { z } from "zod";
import { analyze, countTokens, type XRayReport } from "../core/analyzer.js";
import { createServer, fullPageIntent, relevantReadOptions, relevantReadResult } from "../mcp/server.js";

export type AdaptiveReadOptions = z.input<typeof relevantReadOptions>;

export async function readAdaptive(source: string | XRayReport, options: AdaptiveReadOptions) {
  const settings = relevantReadOptions.parse(options);
  const report = typeof source === "string" ? await analyze(source, settings) : source;
  if (!report.markdown.trim()) throw new Error("Page extraction returned no Markdown");

  const expected = relevantReadResult(report, settings);
  const rankedMarkdown = expected.content[0].text;
  const fullMarkdownTokens = report.markdownTokens;
  const rankedMarkdownTokens = countTokens(rankedMarkdown);
  const params: CallToolRequest["params"] = {
    name: "read_relevant",
    arguments: {
      url: report.url,
      query: settings.query,
      ...(options.maxSections === undefined ? {} : { maxSections: settings.maxSections }),
      ...(options.maxTokens === undefined ? {} : { maxTokens: settings.maxTokens }),
      ...(settings.includeImageLinks ? { includeImageLinks: true } : {}),
    },
  };
  // This fresh SDK session initializes with request ID 0, then sends one tool call.
  const rankedRoundTripTokens =
    countTokens(JSON.stringify({ method: "tools/call", params, jsonrpc: "2.0", id: 1 })) +
    countTokens(JSON.stringify({ result: expected, jsonrpc: "2.0", id: 1 }));
  const fullFits = fullMarkdownTokens <= settings.maxTokens;
  const receipt = {
    fullMarkdownTokens,
    rankedMarkdownTokens,
    rankedRoundTripTokens,
    maxTokens: settings.maxTokens,
    partial: report.partial,
    snapshotHash: report.snapshotHash,
    tokenizer: report.tokenizer,
  };

  // Nth-item and whole-page summary questions lost accuracy on selected text in fresh tests, so they read the
  // whole page unless the caller set an explicit budget that the page exceeds.
  if (fullPageIntent(settings.query) && (options.maxTokens === undefined || fullFits)) {
    return {
      strategy: "full",
      reason: "intent-needs-full-page",
      markdown: report.markdown,
      receipt: { ...receipt, deliveredTokens: fullMarkdownTokens, selectedCostTokens: fullMarkdownTokens },
    } as const;
  }
  if (fullFits && (!rankedMarkdown || fullMarkdownTokens <= rankedRoundTripTokens)) {
    return {
      strategy: "full",
      reason: rankedMarkdown ? "full-no-costlier" : "no-ranked-content",
      markdown: report.markdown,
      receipt: { ...receipt, deliveredTokens: fullMarkdownTokens, selectedCostTokens: fullMarkdownTokens },
    } as const;
  }
  if (!rankedMarkdown) throw new Error("No ranked section fits the payload budget, and full Markdown exceeds it");

  const server = createServer(async () => report);
  const client = new Client({ name: "token-xray-adaptive-reader", version: "1.0.0" });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  try {
    await Promise.all([client.connect(clientTransport), server.connect(serverTransport)]);
    const result = await client.callTool(params);
    const first = Array.isArray(result.content) ? result.content[0] : undefined;
    if (result.isError) throw new Error(`read_relevant: ${first?.type === "text" ? first.text : "MCP tool failed"}`);
    if (first?.type !== "text" || first.text !== rankedMarkdown) {
      throw new Error("Ranked Markdown did not match the preflight");
    }
    return {
      strategy: "sections",
      reason: fullFits ? "sections-cheaper" : "full-over-budget",
      markdown: first.text,
      receipt: { ...receipt, deliveredTokens: rankedMarkdownTokens, selectedCostTokens: rankedRoundTripTokens },
    } as const;
  } finally {
    await client.close();
    await server.close();
  }
}
