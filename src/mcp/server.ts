#!/usr/bin/env node
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import pricing from "../../config/pricing.json" with { type: "json" };
import { analyze, countTokens, type AnalyzeOptions, type XRayReport } from "../core/analyzer.js";

const stopWord = /^(?:a|an|and|are|as|at|be|by|can|could|do|does|for|from|how|if|in|is|it|of|on|or|the|that|to|was|were|what|when|where|whether|which|who|why|with)$/;
const words = (text: string) => text.match(/[\p{L}\p{N}_]+/gu) ?? [];
const queryWords = (text: string) => [...new Set(words(text))].filter(word => word.length > 1 && !stopWord.test(word));
const querySynonyms = new Map<string, string[]>([
  ["accessibility", ["accessible"]],
  ["behavior", ["conduct", "reluctant"]],
  ["change", ["alter", "unless", "otherwise", "decided"]],
  ["browser", ["user", "agent"]],
  ["caveat", ["depending", "defined", "definition"]],
  ["choose", ["decide", "select"]],
  ["concern", ["caveat", "issue", "pitfall"]],
  ["effect", ["impact", "runtime", "behavior"]],
  ["evaluate", ["examine"]],
  ["field", ["attribute"]],
  ["prevent", ["fail", "block", "stop"]],
  ["suitable", ["appropriate"]],
  ["stimulate", ["spur", "boost"]],
  ["stimulating", ["spur", "boost"]],
]);
const termsFor = (text: string) => {
  return [...new Set(queryWords(text).flatMap(word => [word, ...(querySynonyms.get(word) ?? [])]))];
};
const entityTermsFor = (text: string) => [...new Set(words(text)
  .filter(word => (/\p{Lu}/u.test(word) || /\p{N}/u.test(word)) && !stopWord.test(word.toLowerCase()))
  .map(word => word.toLowerCase()))];
const phrasesFor = (text: string) => {
  const tokens = words(text.toLowerCase());
  return [...new Set(tokens.slice(0, -1).flatMap((word, index) =>
    word.length > 1 && !stopWord.test(word)
      && tokens[index + 1].length > 1 && !stopWord.test(tokens[index + 1])
      ? [`${word} ${tokens[index + 1]}`] : []))];
};

function search(report: XRayReport, term: string) {
  if (!term) return report.sections;
  const query = term.trim().toLowerCase();
  const asksForSources = /\b(?:references?|sources?|citations?|bibliography)\b/.test(query);
  const literal = [
    ...report.sections.filter(s => s.heading.toLowerCase().includes(query)),
    ...report.sections.filter(s => !s.heading.toLowerCase().includes(query) && s.markdown.toLowerCase().includes(query)),
  ];
  if (literal.length) return literal;
  // Natural-language fallback: rare question terms distinguish sections better than page-wide terms.
  const terms = termsFor(query);
  const entityTerms = entityTermsFor(term);
  const phrases = phrasesFor(query);
  const searchable = report.sections.filter(section => asksForSources
    || !/^(?:references?|sources?|further reading|external links|bibliography)\b/i.test(section.heading.trim())
    || (section.tokenCount <= 8000 && entityTerms.some(word => section.markdown.toLowerCase().includes(word))));
  const scores = searchable.map(section => ({ section, title: section.heading.toLowerCase(),
    body: section.markdown.toLowerCase(), score: 0 }));
  for (const word of terms) {
    const hits = scores.filter(s => s.body.includes(word) || s.title.includes(word));
    const weight = Math.log(1 + scores.length / (1 + hits.length));
    for (const hit of hits) hit.score += weight * (hit.title.includes(word) ? 2 : 1);
    // The top-level page introduction often defines the named API and its limits.
    const intro = scores.find(s => s.section.level === 1 && s.title.includes(word));
    if (intro && report.title.toLowerCase().includes(word)) intro.score += 2 * weight;
  }
  for (const word of entityTerms) {
    const hits = scores.filter(s => s.body.includes(word) || s.title.includes(word));
    const weight = Math.log(1 + scores.length / (1 + hits.length));
    for (const hit of hits) hit.score += 3 * weight;
  }
  for (const phrase of phrases) {
    const hits = scores.filter(s => s.body.includes(phrase) || s.title.includes(phrase));
    const weight = Math.log(1 + scores.length / (1 + hits.length));
    for (const hit of hits) hit.score += 3 * weight;
  }
  return scores.filter(s => s.score > 0).sort((a, b) => b.score - a.score).map(s => s.section);
}

function outlineFor(report: XRayReport, offset: number, limit: number | undefined, query: string) {
  const term = query.trim();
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

function selectPayload(candidates: XRayReport["sections"], mode: "markdown" | "json", maxTokens?: number) {
  const payload = (selected: XRayReport["sections"]) => mode === "markdown"
    ? selected.map(s => s.markdown).join("\n\n")
    : selected.map(({ id, heading, markdown }) => ({ id, heading, markdown }));
  const measure = (value: ReturnType<typeof payload>) => countTokens(typeof value === "string" ? value : JSON.stringify(value));
  const selected: XRayReport["sections"] = [];
  const omittedSectionIds: string[] = [];
  for (const section of candidates) {
    if (maxTokens !== undefined && measure(payload([...selected, section])) > maxTokens) omittedSectionIds.push(section.id);
    else selected.push(section);
  }
  const sections = payload(selected);
  const deliveredTokens = measure(sections);
  if (maxTokens === undefined && deliveredTokens > 8000) throw new Error("Selection exceeds 8000-token budget");
  return { sections, deliveredTokens, omittedSectionIds, selectedCount: selected.length };
}

function savings(report: XRayReport, deliveredTokens: number) {
  const pct = (saved: number, base: number) => base === 0 ? 0 : Number((((base - saved) / base) * 100).toFixed(2));
  return {
    rawTokens: report.rawTokens,
    fullMarkdownTokens: report.markdownTokens,
    deliveredTokens,
    savedVsRawPct: pct(deliveredTokens, report.rawTokens),
    savedVsMarkdownPct: pct(deliveredTokens, report.markdownTokens),
    estUsdSaved: Number(((report.markdownTokens - deliveredTokens) / 1_000_000 * pricing.pricePerMillionInputTokens).toFixed(6)),
  };
}

export const relevantReadOptions = z.object({
  includeImageLinks: z.boolean().default(false),
  query: z.string().trim().min(1).describe("Question or phrase to match"),
  maxSections: z.number().int().positive().max(250).default(5),
  maxTokens: z.number().int().positive().max(8000).default(8000),
});

export function relevantReadResult(report: XRayReport, { query, maxSections, maxTokens }: z.output<typeof relevantReadOptions>) {
  const ranked = search(report, query);
  const { sections, deliveredTokens, omittedSectionIds, selectedCount } =
    selectPayload(ranked.slice(0, maxSections), "markdown", maxTokens);
  if (typeof sections !== "string") throw new Error("Expected Markdown sections");
  const receipt = {
    ...savings(report, deliveredTokens),
    model: pricing.model,
    partial: report.partial,
    matchedSections: ranked.length,
    returnedSections: selectedCount,
    ...(omittedSectionIds.length ? { omittedSectionIds } : {}),
  };
  return { content: [{ type: "text" as const, text: sections }, { type: "text" as const, text: JSON.stringify(receipt) }] };
}

export function createServer(analyzePage: (url: string, options?: AnalyzeOptions) => Promise<XRayReport> = analyze) {
  const server = new McpServer({ name: "token-xray-mcp", version: "1.0.0" });
  let latest: { url: string; includeImageLinks: boolean; report: XRayReport } | undefined;
  async function snapshot(url: string, hash?: string, includeImageLinks = false) {
    if (hash && latest?.url === url && latest.includeImageLinks === includeImageLinks
      && latest.report.snapshotHash === hash) return latest.report;
    const report = await analyzePage(url, { includeImageLinks });
    if (hash && hash !== report.snapshotHash) throw new Error("Page changed; inspect the outline again");
    latest = { url, includeImageLinks, report };
    return report;
  }

  server.tool(
    "inspect_outline",
    "List headings. Images are text-only by default; set includeImageLinks to keep image links and alt text. Follow nextOffset or search by phrase/question; reuse snapshotHash for paging and reading.",
    { url: z.string().describe("HTTP(S) URL or raw HTML"), includeImageLinks: z.boolean().default(false),
      maxSections: z.number().int().positive().max(250).optional(),
      offset: z.number().int().nonnegative().default(0), query: z.string().default(""), snapshotHash: z.string().optional() },
    async ({ url, includeImageLinks, maxSections, offset, query, snapshotHash }) => {
      const report = await snapshot(url, snapshotHash, includeImageLinks);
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
      includeImageLinks: z.boolean().default(false),
      sectionIds: z.array(z.string()).min(1).describe("Section IDs from inspect_outline"),
      snapshotHash: z.string().optional(),
      mode: z.enum(["markdown", "json"]).default("markdown"),
      maxTokens: z.number().int().positive().max(8000).optional()
        .describe("Optional maximum tokens for the returned section payload; sections that do not fit are skipped"),
    },
    async ({ url, includeImageLinks, sectionIds, mode, snapshotHash, maxTokens }) => {
      const report = await snapshot(url, snapshotHash, includeImageLinks);
      const candidates = [...new Set(sectionIds)].map(id => {
        const section = report.sections.find(s => s.id === id);
        if (!section) throw new Error(`Unknown section ID: ${id}`);
        return section;
      });
      const { sections, deliveredTokens, omittedSectionIds, selectedCount } = selectPayload(candidates, mode, maxTokens);
      const receipt = {
        url: report.url,
        snapshotHash: report.snapshotHash,
        ...savings(report, deliveredTokens),
        model: pricing.model,
        reason: `${selectedCount} of ${report.sections.length} sections requested; scripts ${report.buckets[0].pctOfRaw}%, chrome ${report.buckets[1].pctOfRaw}%${report.partial ? "; extraction partial" : ""}`,
        ...(maxTokens === undefined ? {} : { maxTokens, omittedSectionIds }),
      };

      const text = JSON.stringify({ sections, receipt });
      return { content: [{ type: "text", text }], _meta: { responseTextTokens: countTokens(text) } };
    },
  );

  server.tool(
    "read_relevant",
    "Read the highest-ranked Markdown sections for a question in one call. For multi-part questions, answer every clause and include requested explanations or qualifications supported by the returned evidence. Do not infer that the full page omits a topic from its absence in selected sections. Images are text-only by default; set includeImageLinks to keep image links and alt text. Use the outline tools for manual exploration.",
    { url: z.string().describe("HTTP(S) URL or raw HTML"), ...relevantReadOptions.shape },
    async ({ url, ...options }) => relevantReadResult(await snapshot(url, undefined, options.includeImageLinks), options),
  );

  return server;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const server = createServer();
  await server.connect(new StdioServerTransport());
}
