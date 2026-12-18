import { JSDOM } from "jsdom";
import TurndownService from "turndown";
import { gfm } from "turndown-plugin-gfm";
import { createHash } from "node:crypto";
import { marked } from "marked";
import type { Token } from "parse5";
import { countTokens, encodeTokens, tokenByteLength } from "./tokens.js";
import { assertPublicUrl, publicOnly } from "./guard.js";
import { authFor, playwrightRenderer, RendererUnavailableError, sameAuthScope, type Renderer } from "./access.js";

export { countTokens } from "./tokens.js";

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
  markdown: string;
  markdownTokens: number;
  sections: SectionOutline[];
  partial: boolean;
  /** Why extraction may be incomplete: truncated, login_wall, blocked, js_required, thin_content. */
  partialReasons: PartialReason[];
  access: { rendered: boolean; authenticated: boolean; note?: string };
  fetchedAt: string;
  snapshotHash: string;
  tokenizer: "o200k_base";
}

export type PartialReason = "truncated" | "login_wall" | "blocked" | "js_required" | "thin_content";

export interface FetchResult {
  html: string;
  url: string;
  status?: number;
  partial: boolean;
  warning?: string;
  rendered?: boolean;
  authenticated?: boolean;
}

export interface AnalyzeOptions {
  includeImageLinks?: boolean;
  /** auto renders with Playwright only when static HTML is a JS shell, a login wall, or HTTP-blocked. */
  render?: "auto" | "never" | "always";
  renderer?: Renderer;
  timeoutMs?: number;
}

function omitImageLinks(document: Document): boolean {
  const images = Array.from(document.querySelectorAll("picture, img:not(picture img)"));
  const imageLinks = new Set<HTMLAnchorElement>();
  const description = new Map<Element, string>();
  for (const image of images) {
    const alt = (image.matches("img") ? image : image.querySelector("img"))?.getAttribute("alt")
      ?.replace(/\s+/g, " ").trim() ?? "";
    const caption = image.closest("figure")?.querySelector(":scope > figcaption")?.textContent?.replace(/\s+/g, " ").trim();
    description.set(image, alt && alt !== caption ? ` [Image description: ${alt}] ` : "");
    const link = image.closest<HTMLAnchorElement>("a[href]");
    if (link && !link.textContent?.trim() && !link.querySelector(":is(audio, video, iframe, object, embed)")) {
      imageLinks.add(link);
    }
  }
  for (const [image, text] of description) {
    if (text) image.replaceWith(document.createTextNode(text));
    else image.remove();
  }
  for (const link of imageLinks) link.replaceWith(...link.childNodes);
  return images.length > 0;
}

function markdownForDom(dom: JSDOM): string {
  const document = dom.window.document;
  const turndown = new TurndownService({
    headingStyle: "atx",
    bulletListMarker: "-",
    codeBlockStyle: "fenced",
  });
  const escape = turndown.escape.bind(turndown);
  turndown.escape = value => escape(value).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  turndown.use(gfm);
  for (const link of document.querySelectorAll("h1 a[href^='#'], h2 a[href^='#'], h3 a[href^='#']")) {
    if (link.matches(".headerlink") || !link.textContent?.trim()) link.remove();
  }
  turndown.addRule("headingBacklink", {
    filter: node => node.matches("a.toc-backref"),
    replacement: content => content,
  });
  turndown.addRule("sourceCode", {
    filter: "pre",
    replacement: (_content, node) => {
      const code = (node.textContent ?? "").replace(/\n$/, "");
      const ticks = code.match(/`+/g) ?? [];
      const fence = "`".repeat(ticks.reduce((n, run) => Math.max(n, run.length + 1), 3));
      const language = node.querySelector("code")?.className.match(/\blanguage-([\w+-]+)/)?.[1] ?? "";
      return `\n\n${fence}${language}\n${code}\n${fence}\n\n`;
    },
  });
  turndown.addRule("inlineCode", {
    filter: node => node.nodeName === "CODE" && node.parentElement?.nodeName !== "PRE",
    replacement: (_content, node) => {
      const code = (node.textContent ?? "").replace(/\r\n?|\n/g, " ");
      if (!code) return "";
      const delimiter = "`".repeat((code.match(/`+/g) ?? []).reduce((n, run) => Math.max(n, run.length + 1), 1));
      const padding = /^`|^ .*?[^ ].* $|`$/.test(code) ? " " : "";
      return `${delimiter}${padding}${code}${padding}${delimiter}`;
    },
  });
  turndown.remove(node => ["SCRIPT", "STYLE", "NOSCRIPT", "TEMPLATE", "SVG"].includes(node.nodeName));
  // GFM's default row renderer emits blank lines for <td><p>...</p></td>,
  // splitting data from its header. Keep complex table semantics as inline HTML.
  turndown.addRule("sourceTable", {
    filter: "table",
    replacement: (_content, node) => {
      const table = node as HTMLTableElement;
      const rows = Array.from(table.rows);
      if (!rows[0]?.cells.length || !Array.from(rows[0].cells).every(c => c.tagName === "TH")
        || table.querySelector("caption, [rowspan], [colspan], pre, table, ul, ol, dl")
        || rows.some(row => row.cells.length !== rows[0].cells.length)) {
        return `\n\n${table.outerHTML}\n\n`;
      }
      const lines = rows.map(row => "| " + Array.from(row.cells, cell =>
        turndown.turndown(cell.innerHTML).trim().replace(/\s*\n+\s*/g, "<br>").replace(/\|/g, "\\|")
      ).join(" | ") + " |");
      lines.splice(1, 0, "|" + Array(rows[0].cells.length).fill("---").join("|") + "|");
      return `\n\n${lines.join("\n")}\n\n`;
    },
  });
  const landmarks = "main, [role=main], aside, [role=note], [role=alert]";
  const hasMain = document.querySelector("main, [role=main]")?.textContent?.trim();
  const source = hasMain ? Array.from(document.querySelectorAll(landmarks))
    .filter(node => !node.parentElement?.closest(landmarks)).map(node => node.outerHTML).join("\n\n")
    : document.body?.innerHTML || "";
  return turndown.turndown(source).trim();
}

const bucketNames = ["scripts_styles", "chrome_nav", "ads_recommendations", "main_content"] as const;

function classifyElement(element: Element): BucketName {
  if (element.matches('script, style, noscript, template, svg, link[rel~="stylesheet"]')) return "scripts_styles";
  if (element.closest('[role=note], [role=alert], .admonition')) return "main_content";

  // A heading is never an ad block itself: `<h2 id="recommendations-for-specific-setups">` is article structure.
  if (!element.matches("h1, h2, h3, h4, h5, h6") && (element.matches(
    '[class^="ad-" i], [class*=" ad-" i], [id^="ad_" i], [data-ad], [data-ad-slot], [aria-label*="sponsor" i], [class*="related-" i], .related, [id^="related" i], [class*="recommendation" i], [id^="recommendation" i]'
  ) || /^(related (articles|posts|products|stories)|customers also bought|you may also like|more from)\b/i.test(
    element.querySelector(":scope > :is(h2,h3,h4)")?.textContent?.trim() ?? ""
  ) && element.matches("section, aside, div") && !element.matches("main, article, [role=main]"))) {
    return "ads_recommendations";
  }
  if (element.matches(
    'nav, [role=navigation], [class*="cookie-banner" i], [id*="cookie-banner" i], [class*="consent-banner" i], [id*="consent-banner" i], [class*="breadcrumb" i]'
  ) || (element.matches("header") && !element.closest("main, article, [role=main]") && !element.querySelector("h1"))) {
    return "chrome_nav";
  }
  if (!element.closest("main, article, aside, [role=main]") && element.matches("div, ul, ol, section") && element.children.length >= 2 &&
      !element.querySelector("p, h1, h2, h3, table, article, main, pre")) {
    const textLength = element.textContent?.trim().length ?? 0;
    if (textLength > 0 && textLength < 400) {
      const links = Array.from(element.querySelectorAll("a[href]"));
      if (links.length >= 3 && links.reduce((sum, link) => sum + (link.textContent?.trim().length ?? 0), 0) > textLength * 0.6) {
        return "chrome_nav";
      }
    }
  }
  return "main_content";
}

function decompose(dom: JSDOM, html: string, tokens: number[]): BucketReport[] {
  const reports = bucketNames.map(bucket => ({ bucket, tokens: 0, pctOfRaw: 0, blocks: 0, sampleSelectors: [] as string[] }));
  const events: { offset: number; index: number; delta: number }[] = [];
  function addSpan(index: number, start: number, end: number, selector: string) {
    events.push({ offset: start, index, delta: 1 }, { offset: end, index, delta: -1 });
    const report = reports[index];
    report.blocks++;
    if (report.sampleSelectors.length < 5 && !report.sampleSelectors.includes(selector)) report.sampleSelectors.push(selector);
  }
  const removals: Element[] = [];
  for (const element of dom.window.document.querySelectorAll("*")) {
    if (element.hasAttribute("style")) {
      const location = (dom.nodeLocation(element) as Token.ElementLocation | null | undefined)?.attrs?.style;
      if (location) addSpan(0, location.startOffset, location.endOffset, "[style]");
    }
    const bucket = classifyElement(element);
    if (bucket === "main_content") continue;
    const location = dom.nodeLocation(element);
    if (location) addSpan(bucketNames.indexOf(bucket), location.startOffset, location.endOffset, element.localName);
    removals.push(element);
  }
  for (const element of removals) element.remove();

  // Attribute each original BPE token once, by the bucket containing its first UTF-8 byte.
  events.sort((a, b) => a.offset - b.offset);
  const active = [0, 0, 0];
  let tokenIndex = 0;
  let tokenStart = 0;
  let byteBoundary = 0;
  let lastOffset = 0;
  for (const { offset, index, delta } of [...events, { offset: html.length, index: 0, delta: 0 }]) {
    byteBoundary += Buffer.byteLength(html.slice(lastOffset, offset));
    const bucket = active[0] > 0 ? 0 : active[2] > 0 ? 2 : active[1] > 0 ? 1 : 3;
    while (tokenIndex < tokens.length && tokenStart < byteBoundary) {
      reports[bucket].tokens++;
      tokenStart += tokenByteLength(tokens[tokenIndex++]);
    }
    active[index] += delta;
    lastOffset = offset;
  }
  for (const report of reports) {
    report.pctOfRaw = tokens.length ? Number((100 * report.tokens / tokens.length).toFixed(2)) : 0;
  }
  return reports;
}

export function splitMarkdown(markdown: string): SectionOutline[] {
  const sections: SectionOutline[] = [];
  const lines = markdown.split("\n");
  let heading = "Summary / Intro";
  let level: SectionOutline["level"] = 0;
  let start = 0;
  let fence: string | undefined;
  const emit = (text: string, label: string, depth: SectionOutline["level"]) => {
    const markdown = text.trim();
    if (!markdown) return;
    sections.push({
      id: `s${sections.length.toString(36)}`,
      heading: label,
      level: depth,
      tokenCount: countTokens(markdown),
      preview: markdown.replace(/^#{1,6}\s+/gm, "").replace(/\s+/g, " ").slice(0, 200),
      markdown,
    });
  };
  const emitText = (end: number) => {
    const text = lines.slice(start, end).join("\n").trim();
    if (!text) return;
    if (countTokens(text) <= 1200) {
      emit(text, heading, level);
      return;
    }
    // Break only at safe Markdown block boundaries; never cut a fenced block.
    let chunk = "";
    let block = "";
    let blockFence: string | undefined;
    function appendBlock() {
      if (chunk && countTokens(chunk + block) > 1200) {
        emit(chunk, heading, level);
        chunk = "";
      }
      chunk += block;
      block = "";
    }
    for (const line of lines.slice(start, end)) {
      blockFence = updateFence(line, blockFence);
      block += `${line}\n`;
      if (!blockFence && !line.trim()) appendBlock();
    }
    appendBlock();
    emit(chunk, heading, level);
  };
  const tableName = (firstLine: string) => {
    const caption = firstLine.replace(/<[^>]+>/g, " ").replace(/\|/g, " ").replace(/\s+/g, " ").trim().slice(0, 60);
    return `${level ? `${heading} — ` : ""}Table${caption ? `: ${caption}` : ""}`;
  };
  for (let i = 0; i < lines.length; i++) {
    const wasFenced = fence !== undefined;
    fence = updateFence(lines[i], fence);
    if (wasFenced || fence) continue;

    const match = /^(#{1,3})[ \t]+(.+)$/.exec(lines[i]);
    if (match) {
      emitText(i);
      const headingHtml = marked.parseInline(match[2].replace(/[ \t]+#+[ \t]*$/, ""), { async: false });
      heading = (JSDOM.fragment(headingHtml).textContent ?? "").trim();
      level = match[1] === "#" ? 1 : match[1] === "##" ? 2 : 3;
      start = i;
    } else if (/^\|.*\|$/.test(lines[i]) && /^\|\s*:?-+:?\s*(?:\|\s*:?-+:?\s*)*\|$/.test(lines[i + 1] ?? "")) {
      emitText(i);
      const tableStart = i;
      while (/^\|.*\|$/.test(lines[i + 1] ?? "")) i++;
      emit(lines.slice(tableStart, i + 1).join("\n"), tableName(lines[tableStart]), 0);
      start = i + 1;
    } else if (/^<table\b/i.test(lines[i])) {
      emitText(i);
      const tableStart = i;
      let nested = 0;
      do {
        nested += (lines[i].match(/<table\b/gi) || []).length - (lines[i].match(/<\/table>/gi) || []).length;
        if (!nested || i + 1 === lines.length) break;
        i++;
      } while (true);
      emit(lines.slice(tableStart, i + 1).join("\n"), tableName(lines[tableStart]), 0);
      start = i + 1;
    }
  }
  emitText(lines.length);
  const counts = new Map<string, number>();
  const seen = new Map<string, number>();
  for (const { heading } of sections) counts.set(heading, (counts.get(heading) ?? 0) + 1);
  for (const section of sections) {
    const name = section.heading;
    const part = (seen.get(name) ?? 0) + 1;
    seen.set(name, part);
    if (counts.get(name)! > 1) section.heading = `${name} (${part}/${counts.get(name)})`;
  }
  return sections;
}

function updateFence(line: string, fence: string | undefined): string | undefined {
  const match = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
  if (!match) return fence;
  if (!fence) return match[1];
  return match[1][0] === fence[0] && match[1].length >= fence.length && !match[2].trim() ? undefined : fence;
}

export async function fetchHtml(input: string, timeoutMs = 10_000, headers: Record<string, string> = {}): Promise<FetchResult> {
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
    // Follow redirects manually so configured credentials never leave their host scope.
    let current = url.toString();
    let response: Response;
    let authenticated = Object.keys(headers).length > 0;
    for (let hops = 0; ; hops++) {
      if (publicOnly()) await assertPublicUrl(new URL(current));
      response = await fetch(current, {
        headers: { "user-agent": "Token-X-Ray-MCP/1.0 (+static HTML)", ...(authenticated ? headers : {}) },
        redirect: "manual",
        signal: controller.signal,
      });
      const location = response.status >= 300 && response.status < 400 ? response.headers.get("location") : null;
      if (!location) break;
      if (hops >= 10) throw new Error("Fetch failed: too many redirects");
      const next = new URL(location, current);
      if (!["http:", "https:"].includes(next.protocol)) throw new Error("Only HTTP(S) URLs are supported");
      if (authenticated && !sameAuthScope(current, next.toString())) authenticated = false;
      current = next.toString();
    }
    if (!response.ok) throw new FetchStatusError(response.status);
    const limit = 5 * 1024 * 1024;
    const decoder = new TextDecoder();
    const reader = response.body?.getReader();
    const chunks: string[] = [];
    let size = 0;
    let partial = false;
    while (reader) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(decoder.decode(value.subarray(0, limit - size), { stream: true }));
      size += value.byteLength;
      if (size > limit) {
        partial = true;
        await reader.cancel();
        break;
      }
    }
    chunks.push(decoder.decode());
    const html = chunks.join("");
    if (!html.trim()) throw new Error("Fetch returned no HTML");
    return { html, url: current, status: response.status, partial, authenticated };
  } finally {
    clearTimeout(timer);
  }
}

export class FetchStatusError extends Error {
  constructor(readonly status: number) {
    super(`Fetch failed: HTTP ${status}`);
  }
}

const isHttpUrl = (input: string) => {
  try {
    return ["http:", "https:"].includes(new URL(input).protocol);
  } catch {
    return false;
  }
};

export async function analyze(input: string, options: AnalyzeOptions = {}): Promise<XRayReport> {
  const mode = options.render ?? (process.env.TOKEN_XRAY_RENDER as AnalyzeOptions["render"]) ?? "auto";
  const timeoutMs = options.timeoutMs ?? 10_000;
  // Hosted mode never renders and never sends configured credentials.
  if (publicOnly()) return analyzeFetched(await fetchHtml(input, timeoutMs), options);
  if (!isHttpUrl(input) || mode === "never") return analyzeFetched(await fetchHtml(input, timeoutMs, authFor(input)?.headers), options);

  const auth = authFor(input);
  let staticReport: XRayReport | undefined;
  let blocked: FetchStatusError | undefined;
  if (mode === "auto") {
    try {
      staticReport = analyzeFetched(await fetchHtml(input, timeoutMs, auth?.headers), options);
    } catch (error) {
      if (!(error instanceof FetchStatusError) || ![401, 403, 429].includes(error.status)) throw error;
      blocked = error;
    }
    const reasons = staticReport?.partialReasons ?? [];
    const wantsRender = blocked || reasons.includes("js_required") || reasons.includes("blocked")
      || (reasons.includes("login_wall") && auth?.storageState);
    if (staticReport && !wantsRender) return staticReport;
  }

  try {
    const page = await (options.renderer ?? playwrightRenderer)(input, { storageState: auth?.storageState, timeoutMs });
    const rendered = analyzeFetched({ html: page.html, url: page.url, partial: false, rendered: true,
      authenticated: Boolean(auth?.storageState) }, options);
    // Keep the static snapshot when rendering added nothing.
    if (!staticReport || rendered.markdownTokens > staticReport.markdownTokens) return rendered;
    return { ...staticReport, access: { ...staticReport.access, note: "Rendering added no content" } };
  } catch (error) {
    if (!(error instanceof RendererUnavailableError) || (!staticReport && !blocked)) throw error;
    if (!staticReport) throw new Error(`${blocked!.message}; ${error.message}`);
    return { ...staticReport, access: { ...staticReport.access, note: error.message } };
  }
}

function looksLikeJsShell(document: Document, html: string, markdownTokens: number, scriptPct: number) {
  if (markdownTokens >= 200) return false;
  const mount = document.querySelector("#root, #app, #__next, #__nuxt, [data-reactroot], app-root");
  const emptyMount = mount !== null && (mount.textContent ?? "").trim().length < 40;
  const noscript = /<noscript[^>]*>[\s\S]{0,400}?(?:enable|requires?|turn on)\s+javascript/i.test(html);
  return emptyMount || noscript || scriptPct > 50;
}

export function analyzeFetched(fetched: FetchResult, { includeImageLinks = false }: AnalyzeOptions = {}): XRayReport {
  const dom = new JSDOM(fetched.html, {
    url: fetched.url === "raw-html" ? "https://local.invalid/" : fetched.url,
    includeNodeLocations: true,
  });
  try {
  const title = dom.window.document.querySelector("title")?.textContent?.trim()
    || dom.window.document.querySelector("h1")?.textContent?.trim()
    || "Untitled";
  const tokens = encodeTokens(fetched.html);
  const rawTokens = tokens.length;
  const buckets = decompose(dom, fetched.html, tokens);
  const imageLinksOmitted = !includeImageLinks && omitImageLinks(dom.window.document);
  const markdown = markdownForDom(dom);
  const sections = splitMarkdown(markdown);
  const markdownTokens = countTokens(markdown);
  const snapshot = createHash("sha256").update(fetched.html);
  if (imageLinksOmitted) snapshot.update("\0text-only-images");
  const snapshotHash = snapshot.digest("hex").slice(0, 16);

  const hasLoginWall = /^(?:access denied|sign in|log in|subscribe|just a moment|robot check)\b/i.test(title)
    || dom.window.document.querySelector('main form input[type="password"], [data-paywall], [id="paywall"]') !== null;
  const partialReasons: PartialReason[] = [];
  if (fetched.partial) partialReasons.push("truncated");
  if (hasLoginWall) partialReasons.push("login_wall");
  if (markdownTokens < 300 && /\b(?:you(?:'|’)ve been blocked|blocked by network security|access denied|verify you are (?:a )?human|unusual traffic|are you a robot|enable cookies to continue|captcha)\b/i
    .test(`${title}\n${markdown}`)) partialReasons.push("blocked");
  if (!fetched.rendered && looksLikeJsShell(dom.window.document, fetched.html, markdownTokens, buckets[0].pctOfRaw)) {
    partialReasons.push("js_required");
  }
  if (markdownTokens < 30 || buckets[3].pctOfRaw < 3) partialReasons.push("thin_content");
  return {
    url: fetched.url,
    title,
    rawTokens,
    buckets,
    markdown,
    markdownTokens,
    sections,
    partial: partialReasons.length > 0,
    partialReasons,
    access: { rendered: Boolean(fetched.rendered), authenticated: Boolean(fetched.authenticated) },
    fetchedAt: new Date().toISOString(),
    snapshotHash,
    tokenizer: "o200k_base",
  };
  } finally {
    dom.window.close();
  }
}
