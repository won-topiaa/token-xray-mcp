import { JSDOM } from "jsdom";
import { Readability } from "@mozilla/readability";
import { getEncoding } from "js-tiktoken";
import TurndownService from "turndown";
import { gfm } from "turndown-plugin-gfm";
import { createHash } from "node:crypto";

export type BucketName = "scripts_styles" | "chrome_nav" | "ads_recommendations" | "main_content";

export interface BucketReport {
  bucket: BucketName;
  tokens: number;
  pctOfRaw: number;
  blocks: number;
  sampleSelectors: string[];
}

export interface SectionOutline {
  id: string;
  level: 1 | 2 | 3 | 0;
  heading: string;
  tokenCount: number;
  preview: string;
  markdown: string;
}

export interface XRayReport {
  url: string;
  title: string;
  rawTokens: number;
  buckets: BucketReport[];
  markdownTokens: number;
  sections: SectionOutline[];
  partial: boolean;
  fetchedAt: string;
  snapshotHash: string;
  tokenizer: "o200k_base";
}

export interface FetchResult {
  html: string;
  url: string;
  status?: number;
  partial: boolean;
  warning?: string;
}

const encoding = getEncoding("o200k_base");

export function countTokens(text: string): number {
  return encoding.encode(text ?? "").length;
}

function hashId(text: string, index: number): string {
  return createHash("sha1").update(`${text}|${index}`).digest("hex").slice(0, 6);
}

function markdownForDom(dom: JSDOM): string {
  const readability = new Readability(dom.window.document, {
    charThreshold: 20,
  });
  const article = readability.parse();
  const source = article?.content ?? dom.window.document.body?.innerHTML ?? "";
  const articleDom = new JSDOM(source);
  const turndown = new TurndownService({
    headingStyle: "atx",
    bulletListMarker: "-",
    codeBlockStyle: "fenced",
  });
  turndown.use(gfm);
  return turndown.turndown(articleDom.window.document.body.innerHTML).trim();
}

function classifyElement(element: Element): BucketName | null {
  const tag = element.tagName.toLowerCase();
  if (["script", "style", "noscript", "template", "svg", "link"].includes(tag) ||
      element.matches('script[type="application/ld+json"]')) return "scripts_styles";

  if (element.matches(
    'nav, header, footer, aside, [class*="cookie"], [id*="cookie"], [class*="consent"], [id*="consent"], [class*="breadcrumb"]'
  )) return "chrome_nav";

  if (element.matches(
    '[class*="ad-"], [class*="-ad"], [id*="ad_"], [data-ad], [aria-label*="sponsor"], [class*="related"], [id*="related"], [class*="recommend"], [id*="recommend"]'
  )) return "ads_recommendations";

  return null;
}

function collectBucketEstimates(dom: JSDOM): Record<BucketName, { tokens: number; blocks: number; selectors: Set<string> }> {
  const result: Record<BucketName, { tokens: number; blocks: number; selectors: Set<string> }> = {
    scripts_styles: { tokens: 0, blocks: 0, selectors: new Set() },
    chrome_nav: { tokens: 0, blocks: 0, selectors: new Set() },
    ads_recommendations: { tokens: 0, blocks: 0, selectors: new Set() },
    main_content: { tokens: 0, blocks: 0, selectors: new Set() },
  };
  const root = dom.window.document.documentElement;
  const elements = [root, ...Array.from(root.querySelectorAll("*"))];

  for (const element of elements) {
    const classification = classifyElement(element);
    if (!classification) continue;
    if (elements.some(parent => parent !== element && classifyElement(parent) === classification && parent.contains(element))) continue;
    const source = element.outerHTML ?? "";
    result[classification].tokens += countTokens(source);
    result[classification].blocks += 1;
    result[classification].selectors.add(`${element.tagName.toLowerCase()}.${element.classList?.[0] ?? ""}`.replace(/\.$/, ""));
  }

  return result;
}

function normalizeBuckets(rawTokens: number, estimates: Record<BucketName, { tokens: number; blocks: number; selectors: Set<string> }>, html: string): BucketReport[] {
  const names: BucketName[] = ["scripts_styles", "chrome_nav", "ads_recommendations", "main_content"];
  const rawPartitions = names.map(name => estimates[name].tokens);
  let assigned = rawPartitions.reduce((sum, value) => sum + value, 0);

  if (assigned === 0) {
    rawPartitions[names.indexOf("main_content")] = rawTokens;
  } else {
    const rawMain = countTokens(html);
    const mainIndex = names.indexOf("main_content");
    const missingTextEstimate = rawTokens - assigned;
    rawPartitions[mainIndex] = Math.max(0, rawPartitions[mainIndex] + missingTextEstimate);
  }

  const totalEstimate = rawPartitions.reduce((sum, value) => sum + value, 0);
  const integerCounts = rawPartitions.map(value => totalEstimate > 0 ? Math.floor(rawTokens * value / totalEstimate) : 0);
  let remainder = rawTokens - integerCounts.reduce((sum, value) => sum + value, 0);
  const fractions = rawPartitions
    .map((value, index) => ({ index, fraction: totalEstimate > 0 ? (rawTokens * value / totalEstimate) - integerCounts[index] : 0 }))
    .sort((a, b) => b.fraction - a.fraction);
  for (let i = 0; remainder > 0; i++, remainder--) {
    integerCounts[fractions[i % fractions.length].index]++;
  }

  return names.map((bucket, index) => ({
    bucket,
    tokens: integerCounts[index],
    pctOfRaw: rawTokens === 0 ? 0 : Number(((integerCounts[index] / rawTokens) * 100).toFixed(2)),
    blocks: estimates[bucket].blocks,
    sampleSelectors: Array.from(estimates[bucket].selectors).slice(0, 5),
  }));
}

export function splitMarkdown(markdown: string): Omit<SectionOutline, "markdown">[] & SectionOutline[] {
  const sections: SectionOutline[] = [];
  const headingRegex = /^(#{1,3})\s+(.+?)\s*$/gm;
  const matches = Array.from(markdown.matchAll(headingRegex));
  if (matches.length === 0) {
    const markdownSections = splitLongText(markdown, "Summary / Intro", "s0");
    return markdownSections as SectionOutline[];
  }

  if ((matches[0].index ?? 0) > 0) {
    const intro = markdown.slice(0, matches[0].index).trim();
    if (intro) sections.push(...splitLongText(intro, "Summary / Intro", "s0"));
  }

  matches.forEach((match, index) => {
    const start = match.index ?? 0;
    const end = index + 1 < matches.length ? (matches[index + 1].index ?? markdown.length) : markdown.length;
    const body = markdown.slice(start, end).trim();
    const heading = match[2].replace(/[#*_`]/g, "").trim();
    const level = match[1].length as 1 | 2 | 3;
    const baseId = hashId(heading, index);
    const split = splitSectionBody(body, heading, `s${baseId}`, level);
    sections.push(...split);
  });

  for (let i = 0; i < sections.length; i++) {
    sections[i].preview = sections[i].markdown
      .replace(/^#{1,6}\s+/gm, "")
      .replace(/\|/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 200);
  }
  return sections;
}

function splitSectionBody(text: string, heading: string, idPrefix: string, level: 1 | 2 | 3): SectionOutline[] {
  const lines = text.split("\n");
  const chunks: { heading: string; markdown: string; table: boolean }[] = [];
  let textChunk = "";
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (/^\|.*\|/.test(line) && i + 1 < lines.length && /^\|?(?:\s*:?-+:?\s*\|)+/.test(lines[i + 1])) {
      if (textChunk.trim()) chunks.push({ heading, markdown: textChunk.trim(), table: false });
      const tableLines = [line];
      i++;
      while (i < lines.length && /^\|.*\|/.test(lines[i])) {
        tableLines.push(lines[i]);
        i++;
      }
      if (tableLines.length > 0) {
        chunks.push({ heading: `${heading} Table`, markdown: tableLines.join("\n"), table: true });
      }
      textChunk = "";
      continue;
    }
    textChunk += `${line}\n`;
    i++;
  }
  if (textChunk.trim()) chunks.push({ heading, markdown: textChunk.trim(), table: false });
  if (chunks.length === 0) return [];

  const sections: SectionOutline[] = [];
  chunks.forEach((chunk, index) => {
    const chunkId = chunks.length === 1 ? idPrefix : `${idPrefix}-tbl-${index + 1}`;
    sections.push(...splitLongText(chunk.markdown, chunk.heading, chunkId, chunk.table ? 0 : level));
  });
  return sections;
}

function splitLongText(text: string, heading: string, idPrefix: string, level: 1 | 2 | 3 | 0 = 0): SectionOutline[] {
  if (!text.trim()) return [];
  if (countTokens(text) <= 1200) {
    return [{
      id: idPrefix,
      level,
      heading,
      tokenCount: countTokens(text),
      preview: "",
      markdown: text.trim(),
    }];
  }

  const paragraphs = text.split(/\n\s*\n/).filter(Boolean);
  const chunks: string[] = [];
  let current = "";
  for (const paragraph of paragraphs) {
    if (current && countTokens(`${current}\n\n${paragraph}`) > 1200) {
      chunks.push(current);
      current = paragraph;
    } else {
      current = current ? `${current}\n\n${paragraph}` : paragraph;
    }
  }
  if (current) chunks.push(current);
  return chunks.map((chunk, index) => ({
    id: `${idPrefix}.${index + 1}`,
    level,
    heading: chunks.length > 1 ? `${heading} (${index + 1}/${chunks.length})` : heading,
    tokenCount: countTokens(chunk),
    preview: "",
    markdown: chunk.trim(),
  }));
}

export async function fetchHtml(input: string, timeoutMs = 10_000): Promise<FetchResult> {
  let url: URL;
  try {
    url = new URL(input);
  } catch {
    if (/<[a-z][^>]*>/i.test(input)) {
      return { html: input, url: "raw-html", partial: false };
    }
    throw new Error("Input must be an absolute http(s) URL or an HTML string");
  }
  if (!["http:", "https:"].includes(url.protocol)) throw new Error("Only HTTP(S) URLs are supported");

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, {
      headers: { "user-agent": "Token-X-Ray-MCP/1.0 (+static HTML; no JS rendering)" },
      redirect: "follow",
      signal: controller.signal,
    });
    if (!response.ok) throw new Error(`Fetch failed: HTTP ${response.status}`);
    const html = await response.text();
    if (Buffer.byteLength(html, "utf8") > 5 * 1024 * 1024) {
      return { html: html.slice(0, 5 * 1024 * 1024), url: url.toString(), status: response.status, partial: true, warning: "HTML truncated at 5 MB" };
    }
    return { html, url: url.toString(), status: response.status, partial: false };
  } finally {
    clearTimeout(timer);
  }
}

export async function analyze(input: string): Promise<XRayReport> {
  const fetched = await fetchHtml(input);
  const dom = new JSDOM(fetched.html, { url: fetched.url === "raw-html" ? "https://local.invalid/" : fetched.url });
  const title = dom.window.document.querySelector("title")?.textContent?.trim()
    || dom.window.document.querySelector("h1")?.textContent?.trim()
    || "Untitled";
  const rawTokens = countTokens(fetched.html);
  const markdown = markdownForDom(dom);
  const estimates = collectBucketEstimates(dom);
  const buckets = normalizeBuckets(rawTokens, estimates, fetched.html);
  const sections = splitMarkdown(markdown);
  const markdownTokens = countTokens(markdown);
  const snapshotHash = createHash("sha256").update(fetched.html).digest("hex").slice(0, 16);

  const hasLoginWall = /login|sign in|paywall|subscribe/i.test(fetched.html.slice(0, 100_000));
  return {
    url: fetched.url,
    title,
    rawTokens,
    buckets,
    markdownTokens,
    sections,
    partial: fetched.partial || hasLoginWall || markdown.length < 100,
    fetchedAt: new Date().toISOString(),
    snapshotHash,
    tokenizer: "o200k_base",
  };
}
