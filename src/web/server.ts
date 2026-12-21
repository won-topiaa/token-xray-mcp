import { createServer as createHttpServer, type IncomingMessage, type ServerResponse } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize, sep } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import pricing from "../../config/pricing.json" with { type: "json" };
import { analyze, countTokens, type AnalyzeOptions, type XRayReport } from "../core/analyzer.js";
import { BlockedAddressError } from "../core/guard.js";
import { createServer as createMcpServer } from "../mcp/server.js";
import { betaStoreFromEnv, cleanNote, CONSENT_VERSION, normaliseEmail, type BetaStore } from "./beta.js";
import { normaliseSource, readTools, today, usageStoreFromEnv, usageSummary, type UsageCounts, type UsageStore } from "./usage.js";

// The hosted app only ever reads public pages: no rendering, no credentials, no private addresses.
process.env.TOKEN_XRAY_PUBLIC_ONLY ??= "1";

const maxBody = 64 * 1024;
const cacheMs = 5 * 60_000;

/** Pages fetched in the last few minutes, shared by every MCP session and API call on this instance. */
const pages = new Map<string, { at: number; report: Promise<XRayReport> }>();
export function cachedAnalyze(url: string, options: AnalyzeOptions = {}) {
  const key = `${options.includeImageLinks ? 1 : 0}\0${url}`;
  const hit = pages.get(key);
  if (hit && Date.now() - hit.at < cacheMs) return hit.report;
  const report = analyze(url, { ...options, timeoutMs: 15_000 });
  pages.set(key, { at: Date.now(), report });
  report.catch(() => pages.delete(key));
  if (pages.size > 64) pages.delete(pages.keys().next().value!);
  return report;
}

/** A fixed-window counter per client address. Best effort: each instance counts on its own. */
export function rateLimiter(limit: number, windowMs = 60_000) {
  const hits = new Map<string, { start: number; count: number }>();
  return (key: string, now = Date.now()) => {
    const entry = hits.get(key);
    if (!entry || now - entry.start >= windowMs) {
      hits.set(key, { start: now, count: 1 });
      if (hits.size > 10_000) hits.clear();
      return true;
    }
    entry.count += 1;
    return entry.count <= limit;
  };
}
let usageStore: UsageStore = usageStoreFromEnv();
/** Tests swap in their own store. */
export function setUsageStore(store: UsageStore) {
  usageStore = store;
  summaryCache = undefined;
}
let summaryCache: { at: number; value: Promise<Awaited<ReturnType<typeof usageSummary>> & { pricing: typeof pricing }> } | undefined;

/** Counting must never break a request: failures are logged and dropped. */
async function record(delta: Partial<UsageCounts>) {
  try {
    await usageStore.add(today(), delta);
  } catch (error) {
    console.error(JSON.stringify({ usage: "record failed", error: error instanceof Error ? error.message : String(error) }));
  }
}

const textTokens = (result: unknown) => countTokens(textOf(result));

/**
 * Usage of one MCP POST, from its JSON-RPC request and response bodies and the pages it read.
 * See usage.ts for the accounting rules.
 */
export function mcpUsage(request: unknown, response: unknown, pagesRead: XRayReport[], source?: string): Partial<UsageCounts> {
  const calls = new Map<unknown, string>();
  // URLs that read_pages only ranked must not count as pages read by another read in the same batch.
  const pagesCallUrls = new Set<string>();
  const otherReadUrls = new Set<string>();
  for (const message of [request].flat() as { id?: unknown; method?: string; params?: { name?: unknown; arguments?: { url?: unknown; urls?: unknown } } }[]) {
    if (message?.method !== "tools/call" || typeof message.params?.name !== "string") continue;
    calls.set(message.id, message.params.name);
    const args = message.params.arguments;
    if (message.params.name === "read_pages" && Array.isArray(args?.urls)) for (const url of args.urls) if (typeof url === "string") pagesCallUrls.add(url);
    if (readTools.has(message.params.name) && typeof args?.url === "string") otherReadUrls.add(args.url);
  }
  const delta: Partial<UsageCounts> & { byTool: Record<string, number> } = {
    mcpRequests: 1, toolCalls: 0, readCalls: 0, overheadCalls: 0, readTokens: 0, overheadTokens: 0, byTool: {},
  };
  let pagesBaseline: { markdown: number; raw: number } | undefined;
  for (const message of [response].flat() as { id?: unknown; result?: { isError?: boolean; content?: { text?: string }[] } }[]) {
    const tool = calls.get(message?.id);
    if (!tool || !message.result || message.result.isError) continue;
    const tokens = textTokens(message.result);
    delta.toolCalls! += 1;
    delta.byTool[tool] = (delta.byTool[tool] ?? 0) + 1;
    if (readTools.has(tool)) {
      delta.readCalls! += 1;
      delta.readTokens! += tokens;
    } else {
      delta.overheadCalls! += 1;
      delta.overheadTokens! += tokens;
    }
    // read_pages fetches every candidate to rank them: its baseline is the pages it read, from its receipt.
    if (tool === "read_pages") {
      try {
        const receipt = JSON.parse(message.result.content?.at(-1)?.text ?? "{}") as { fullMarkdownTokens?: number; rawTokens?: number };
        pagesBaseline = { markdown: (pagesBaseline?.markdown ?? 0) + (receipt.fullMarkdownTokens ?? 0),
          raw: (pagesBaseline?.raw ?? 0) + (receipt.rawTokens ?? 0) };
      } catch { /* a receipt that does not parse adds no baseline */ }
    }
  }
  const otherReads = Object.entries(delta.byTool).some(([tool, n]) => tool !== "read_pages" && readTools.has(tool) && n > 0);
  if (pagesBaseline) {
    delta.baselineMarkdownTokens = pagesBaseline.markdown;
    delta.baselineRawTokens = pagesBaseline.raw;
  }
  if (delta.readCalls && (!pagesBaseline || otherReads)) {
    const own = pagesBaseline ? pagesRead.filter(report => !pagesCallUrls.has(report.url) || otherReadUrls.has(report.url)) : pagesRead;
    const pages = new Map(own.map(report => [`${report.url}\0${report.snapshotHash}`, report]));
    delta.baselineMarkdownTokens = (delta.baselineMarkdownTokens ?? 0) + [...pages.values()].reduce((sum, r) => sum + r.markdownTokens, 0);
    delta.baselineRawTokens = (delta.baselineRawTokens ?? 0) + [...pages.values()].reduce((sum, r) => sum + r.rawTokens, 0);
  }
  if (source) {
    delta.bySource = { [source]: {
      visits: 0, mcpRequests: 1, readCalls: delta.readCalls ?? 0, baselineMarkdownTokens: delta.baselineMarkdownTokens ?? 0,
      deliveredTokens: (delta.readTokens ?? 0) + (delta.overheadTokens ?? 0),
    } };
  }
  return delta;
}

/**
 * Holds a response's body until `beforeEnd` has run, so work such as counting finishes before the
 * response does (the platform may freeze the process once a response ends).
 */
function holdResponse(res: ServerResponse, beforeEnd: (body: string) => Promise<void>) {
  const chunks: Buffer[] = [];
  const write = res.write.bind(res) as (chunk: Buffer) => boolean;
  const end = res.end.bind(res) as (callback?: () => void) => ServerResponse;
  const take = (chunk: unknown, encoding?: unknown) => {
    if (chunk === undefined || chunk === null || typeof chunk === "function") return;
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as string, typeof encoding === "string" ? encoding as BufferEncoding : "utf8"));
  };
  res.write = ((chunk: unknown, encoding?: unknown, callback?: unknown) => {
    take(chunk, encoding);
    const done = [encoding, callback].find(arg => typeof arg === "function") as (() => void) | undefined;
    done?.();
    return true;
  }) as typeof res.write;
  res.end = ((chunk?: unknown, encoding?: unknown, callback?: unknown) => {
    take(chunk, encoding);
    const done = [chunk, encoding, callback].find(arg => typeof arg === "function") as (() => void) | undefined;
    const body = Buffer.concat(chunks);
    void beforeEnd(body.toString("utf8")).finally(() => {
      if (body.length) write(body);
      end(done);
    });
    return res;
  }) as typeof res.end;
}

let betaStore: BetaStore = betaStoreFromEnv();
/** Tests swap in their own store. */
export function setBetaStore(store: BetaStore) {
  betaStore = store;
}

const xrayLimit = rateLimiter(20);
const betaLimit = rateLimiter(5);
const mcpLimit = rateLimiter(120);
const visitLimit = rateLimiter(10);

/**
 * The caller's address for rate limits. On Amplify, CloudFront sets cloudfront-viewer-address ("ip:port")
 * itself, while x-forwarded-for starts with whatever the caller chose to send, so only the former is trusted.
 * Locally there is no CloudFront, and the socket address is used.
 */
export const clientAddress = (req: Pick<IncomingMessage, "headers" | "socket">) => {
  const viewer = String(req.headers["cloudfront-viewer-address"] ?? "");
  return viewer.replace(/:\d+$/, "") || req.socket.remoteAddress || "unknown";
};

async function readJson(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > maxBody) throw new HttpError(413, "Request body too large");
    chunks.push(chunk);
  }
  if (!size) return undefined;
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new HttpError(400, "Body must be JSON");
  }
}

class HttpError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

function send(res: ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}) {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...headers });
  res.end(JSON.stringify(body));
}

const textOf = (result: unknown) => ((result as { content?: { type: string; text?: string }[] }).content ?? [])
  .map(block => block.type === "text" ? block.text ?? "" : "").join("\n");

/**
 * What an agent would receive for one page, measured by calling the real MCP tools in process:
 * raw HTML, the full Markdown, the outline (inspect_outline) and the answer read (read_adaptive).
 */
export async function xray(url: string, question?: string, analyzePage = cachedAnalyze) {
  const report = await analyzePage(url);
  const mcp = createMcpServer(analyzePage);
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "token-xray-web", version: "1.0.0" });
  await Promise.all([mcp.connect(serverSide), client.connect(clientSide)]);
  try {
    const outline = textOf(await client.callTool({ name: "inspect_outline",
      arguments: { url, snapshotHash: report.snapshotHash } }));
    const read = question
      ? await client.callTool({ name: "read_adaptive", arguments: { url, query: question, snapshotHash: report.snapshotHash } })
      : undefined;
    const blocks = (read?.content ?? []) as { type: string; text?: string }[];
    const receipt = blocks.length > 1 ? JSON.parse(blocks.at(-1)!.text ?? "{}") as Record<string, unknown> : undefined;
    const answerText = read ? textOf(read) : "";
    const body = blocks.length > 1 ? blocks.slice(0, -1).map(b => b.text ?? "").join("\n") : answerText;
    const usd = (tokens: number) => Number((tokens / 1_000_000 * pricing.pricePerMillionInputTokens).toFixed(6));
    const outlineTokens = countTokens(outline);
    const readTokens = read ? countTokens(answerText) : undefined;
    return {
      url: report.url,
      title: report.title,
      fetchedAt: report.fetchedAt,
      tokenizer: report.tokenizer,
      pricing,
      partialReasons: report.partialReasons,
      buckets: report.buckets.map(({ bucket, tokens, pctOfRaw }) => ({ bucket, tokens, pctOfRaw })),
      sections: report.sections.slice(0, 60).map(({ id, level, heading, tokenCount }) => ({ id, level, heading, tokenCount })),
      sectionCount: report.sections.length,
      tokens: {
        raw: report.rawTokens,
        markdown: report.markdownTokens,
        outline: outlineTokens,
        ...(readTokens === undefined ? {} : { read: readTokens, twoStep: outlineTokens + readTokens }),
      },
      usd: { raw: usd(report.rawTokens), markdown: usd(report.markdownTokens), ...(readTokens === undefined ? {} : { read: usd(readTokens) }) },
      ...(question ? {
        question,
        read: {
          strategy: receipt?.strategy, reason: receipt?.reason,
          excerpt: body.length > 4000 ? `${body.slice(0, 4000)}…` : body,
        },
      } : {}),
    };
  } finally {
    await client.close();
    await mcp.close();
  }
}

async function handleXray(req: IncomingMessage, res: ServerResponse) {
  if (req.method !== "POST") throw new HttpError(405, "Use POST");
  if (!xrayLimit(clientAddress(req))) throw new HttpError(429, "Too many requests; try again in a minute");
  const body = await readJson(req) as { url?: unknown; question?: unknown } | undefined;
  const url = typeof body?.url === "string" ? body.url.trim() : "";
  const question = typeof body?.question === "string" ? body.question.trim().slice(0, 300) : "";
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new HttpError(400, "Send an absolute http(s) URL");
  }
  if (!["http:", "https:"].includes(parsed.protocol) || url.length > 2048) throw new HttpError(400, "Send an absolute http(s) URL");
  const result = await xray(parsed.toString(), question || undefined);
  await record({ webAnalyses: 1 });
  send(res, 200, result);
}

async function handleBeta(req: IncomingMessage, res: ServerResponse) {
  if (req.method !== "POST") throw new HttpError(405, "Use POST");
  if (!betaLimit(clientAddress(req))) throw new HttpError(429, "Too many requests; try again in a minute");
  const body = await readJson(req) as { email?: unknown; use?: unknown; consent?: unknown; website?: unknown; lang?: unknown } | undefined;
  // A hidden field people never see: a bot that fills it gets a normal answer and nothing is stored.
  if (typeof body?.website === "string" && body.website.trim()) return send(res, 200, { ok: true });
  const email = normaliseEmail(body?.email);
  if (!email) throw new HttpError(400, "Enter a valid email address");
  if (body?.consent !== true) throw new HttpError(400, "Consent is required to store your email");
  const use = cleanNote(body?.use);
  const lang = body?.lang === "ko" ? "ko" : "en";
  try {
    await betaStore.save({ email, use, lang, consent: CONSENT_VERSION });
  } catch (error) {
    // Never log the address itself.
    console.error(JSON.stringify({ beta: "save failed", error: error instanceof Error ? error.name : "unknown" }));
    throw new HttpError(503, "Could not save your sign-up; please try again later");
  }
  send(res, 200, { ok: true });
}

/** One page view that arrived through a link naming a channel (?ref=). Only the per-channel total is kept. */
async function handleVisit(req: IncomingMessage, res: ServerResponse) {
  if (req.method !== "POST") throw new HttpError(405, "Use POST");
  const body = await readJson(req) as { ref?: unknown } | undefined;
  const source = normaliseSource(body?.ref);
  if (source && visitLimit(clientAddress(req))) {
    await record({ bySource: { [source]: { visits: 1, mcpRequests: 0, readCalls: 0, baselineMarkdownTokens: 0, deliveredTokens: 0 } } });
  }
  res.writeHead(204, { "cache-control": "no-store" });
  res.end();
}

async function handleUsage(req: IncomingMessage, res: ServerResponse) {
  if (req.method !== "GET") throw new HttpError(405, "Use GET");
  if (!summaryCache || Date.now() - summaryCache.at > 60_000) {
    summaryCache = { at: Date.now(), value: usageSummary(usageStore).then(summary => ({ ...summary, pricing })) };
    summaryCache.value.catch(() => { summaryCache = undefined; });
  }
  send(res, 200, await summaryCache.value, { "cache-control": "public, max-age=60" });
}

async function handleMcp(req: IncomingMessage, res: ServerResponse, source?: string) {
  res.setHeader("access-control-allow-origin", "*");
  res.setHeader("access-control-expose-headers", "mcp-session-id");
  if (req.method === "OPTIONS") {
    res.writeHead(204, { "access-control-allow-methods": "POST, GET, DELETE, OPTIONS",
      "access-control-allow-headers": "content-type, mcp-protocol-version, mcp-session-id, authorization, accept" });
    return void res.end();
  }
  if (req.method !== "POST") {
    // Stateless server: no standalone SSE stream and no sessions to delete.
    return send(res, 405, { jsonrpc: "2.0", error: { code: -32000, message: "Method not allowed" }, id: null }, { allow: "POST" });
  }
  if (!mcpLimit(clientAddress(req))) {
    return send(res, 429, { jsonrpc: "2.0", error: { code: -32000, message: "Too many requests" }, id: null });
  }
  const body = await readJson(req);
  const pagesRead: XRayReport[] = [];
  const server = createMcpServer((url, options) => cachedAnalyze(url, options).then(report => {
    pagesRead.push(report);
    return report;
  }));
  holdResponse(res, async text => {
    let response: unknown;
    try {
      response = JSON.parse(text);
    } catch {
      return; // not a JSON-RPC answer (for example an empty 202 for a notification)
    }
    await record(mcpUsage(body, response, pagesRead, source));
  });
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  res.on("close", () => {
    void transport.close();
    void server.close();
  });
  await server.connect(transport);
  await transport.handleRequest(req, res, body);
}

const types: Record<string, string> = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8", ".svg": "image/svg+xml", ".png": "image/png", ".ico": "image/x-icon",
};

/** Local development only: on Amplify the static directory is served by the CDN. */
async function serveStatic(root: string, path: string, res: ServerResponse) {
  if (path === "/connect") path = "/start";
  // Like the deployed routes: /dashboard and /start are served from their .html files.
  const file = normalize(join(root, path.endsWith("/") ? `${path}index.html` : extname(path) ? path : `${path}.html`));
  if (!file.startsWith(root + sep) && file !== root) throw new HttpError(404, "Not found");
  try {
    const data = await readFile(file);
    res.writeHead(200, { "content-type": types[extname(file)] ?? "application/octet-stream" });
    res.end(data);
  } catch {
    throw new HttpError(404, "Not found");
  }
}

export function createWebServer(staticRoot?: string) {
  return createHttpServer(async (req, res) => {
    const url = new URL(req.url ?? "/", "http://localhost");
    const path = url.pathname;
    try {
      if (path === "/api/health") return send(res, 200, { ok: true });
      if (path === "/api/xray") return await handleXray(req, res);
      if (path === "/api/usage") return await handleUsage(req, res);
      if (path === "/api/beta") return await handleBeta(req, res);
      if (path === "/api/visit") return await handleVisit(req, res);
      if (path === "/mcp" || path === "/mcp/") return await handleMcp(req, res, normaliseSource(url.searchParams.get("ref")));
      if (staticRoot && req.method === "GET") return await serveStatic(staticRoot, path, res);
      throw new HttpError(404, "Not found");
    } catch (error) {
      if (res.headersSent) return void res.end();
      const status = error instanceof HttpError ? error.status : error instanceof BlockedAddressError ? 400 : 502;
      const message = error instanceof Error ? error.message : String(error);
      if (status >= 500) console.error(JSON.stringify({ path, error: message }));
      send(res, status, { error: message });
    }
  });
}
