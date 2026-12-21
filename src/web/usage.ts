import { GetObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";

/**
 * Aggregate usage counters. Only numbers are kept: no URL, page content, question or client address.
 *
 * Accounting is conservative. A read tool (read_sections, read_relevant, read_adaptive) is credited
 * with the full Markdown of the page it read as the baseline; read_pages with the full Markdown of the pages it
 * read (from its receipt), not of every candidate it ranked. Outline and ranking calls are pure
 * overhead: they add delivered tokens and no baseline, so a two-step read is not counted twice.
 */
export interface UsageCounts {
  mcpRequests: number;
  toolCalls: number;
  readCalls: number;
  overheadCalls: number;
  /** Full Markdown of the pages the read calls answered from. */
  baselineMarkdownTokens: number;
  /** Raw HTML of the same pages. */
  baselineRawTokens: number;
  /** Tokens the read calls returned. */
  readTokens: number;
  /** Tokens the outline and ranking calls returned. */
  overheadTokens: number;
  webAnalyses: number;
  byTool: Record<string, number>;
  /** The same counts split by the channel a link or connection address named (?ref=), plus page visits per channel. */
  bySource: Record<string, SourceCounts>;
}

export interface SourceCounts {
  visits: number;
  mcpRequests: number;
  readCalls: number;
  baselineMarkdownTokens: number;
  deliveredTokens: number;
}

/**
 * Channels a shared link can name with ?ref=. Anything else counts as "other", so callers cannot add
 * keys of their own to the public usage file.
 */
export const sources = ["registry", "dify", "n8n", "flowise", "disquiet", "geeknews", "hn", "reddit", "discord",
  "x", "glama", "mcpso", "github", "other"] as const;

export function normaliseSource(value: unknown): string | undefined {
  if (typeof value !== "string" || !value.trim()) return undefined;
  const ref = value.trim().toLowerCase();
  return (sources as readonly string[]).includes(ref) ? ref : "other";
}

export const emptyCounts = (): UsageCounts => ({
  mcpRequests: 0, toolCalls: 0, readCalls: 0, overheadCalls: 0, baselineMarkdownTokens: 0, baselineRawTokens: 0,
  readTokens: 0, overheadTokens: 0, webAnalyses: 0, byTool: {}, bySource: {},
});

export function addCounts(into: UsageCounts, delta: Partial<UsageCounts>) {
  for (const key of Object.keys(delta) as (keyof UsageCounts)[]) {
    if (key === "byTool") {
      for (const [tool, n] of Object.entries(delta.byTool ?? {})) into.byTool[tool] = (into.byTool[tool] ?? 0) + n;
    } else if (key === "bySource") {
      into.bySource ??= {};
      for (const [source, counts] of Object.entries(delta.bySource ?? {})) {
        const target = into.bySource[source] ??= { visits: 0, mcpRequests: 0, readCalls: 0, baselineMarkdownTokens: 0, deliveredTokens: 0 };
        for (const [name, n] of Object.entries(counts) as [keyof SourceCounts, number][]) target[name] = (target[name] ?? 0) + (n ?? 0);
      }
    } else {
      into[key] = (into[key] ?? 0) + (delta[key] ?? 0);
    }
  }
  return into;
}

export const readTools = new Set(["read_sections", "read_relevant", "read_adaptive", "read_pages"]);

export interface UsageStore {
  add(day: string, delta: Partial<UsageCounts>): Promise<void>;
  get(day: string): Promise<UsageCounts | undefined>;
}

export class MemoryUsageStore implements UsageStore {
  readonly days = new Map<string, UsageCounts>();
  async add(day: string, delta: Partial<UsageCounts>) {
    for (const key of [day, "total"]) this.days.set(key, addCounts(this.days.get(key) ?? emptyCounts(), delta));
  }
  async get(day: string) {
    return this.days.get(day);
  }
}

type Send = (command: GetObjectCommand | PutObjectCommand) => Promise<unknown>;

/** One JSON object per day plus a running total, updated with conditional writes so concurrent instances never lose a count. */
export class S3UsageStore implements UsageStore {
  private readonly send: Send;
  constructor(private readonly bucket: string, private readonly prefix: string, send?: Send, region?: string) {
    const client = send ? undefined : new S3Client({ region });
    this.send = send ?? (command => client!.send(command as GetObjectCommand));
  }

  private key = (day: string) => `${this.prefix}/${day}.json`;

  private async read(day: string): Promise<{ counts?: UsageCounts; etag?: string }> {
    try {
      const out = await this.send(new GetObjectCommand({ Bucket: this.bucket, Key: this.key(day) })) as
        { Body?: { transformToString(): Promise<string> }; ETag?: string };
      return { counts: addCounts(emptyCounts(), JSON.parse(await out.Body!.transformToString())), etag: out.ETag };
    } catch (error) {
      if (isStatus(error, 404) || (error as { name?: string }).name === "NoSuchKey") return {};
      throw error;
    }
  }

  async get(day: string) {
    return (await this.read(day)).counts;
  }

  private async addOne(day: string, delta: Partial<UsageCounts>) {
    for (let attempt = 0; attempt < 8; attempt++) {
      const { counts, etag } = await this.read(day);
      const next = addCounts(counts ?? emptyCounts(), delta);
      try {
        await this.send(new PutObjectCommand({
          Bucket: this.bucket, Key: this.key(day), Body: JSON.stringify(next), ContentType: "application/json",
          ...(etag ? { IfMatch: etag } : { IfNoneMatch: "*" }),
        }));
        return;
      } catch (error) {
        // 412: someone else wrote first; 409: a concurrent first write. Read again and retry.
        if (!isStatus(error, 412) && !isStatus(error, 409)) throw error;
        await new Promise(done => setTimeout(done, 20 + Math.random() * 60 * (attempt + 1)));
      }
    }
    throw new Error(`Usage counter for ${day} stayed contended`);
  }

  async add(day: string, delta: Partial<UsageCounts>) {
    await Promise.all([this.addOne(day, delta), this.addOne("total", delta)]);
  }
}

const isStatus = (error: unknown, status: number) =>
  (error as { $metadata?: { httpStatusCode?: number } })?.$metadata?.httpStatusCode === status;

export const today = (now = new Date()) => now.toISOString().slice(0, 10);

/** The store for this process: S3 when the Amplify integration is connected, otherwise in memory. */
export function usageStoreFromEnv(env = process.env): UsageStore {
  const bucket = env.USAGE_BUCKET_NAME;
  if (!bucket) return new MemoryUsageStore();
  const environment = (env.AMPLIFY_ENVIRONMENT_NAME ?? "local").replace(/[^\w-]/g, "");
  return new S3UsageStore(bucket, `usage/${environment}`, undefined, env.USAGE_BUCKET_REGION);
}

/** Daily rows for the last `days` days (oldest first) and the running total, cached briefly. */
export async function usageSummary(store: UsageStore, days = 30, now = new Date()) {
  const keys = Array.from({ length: days }, (_, i) => today(new Date(now.getTime() - (days - 1 - i) * 86_400_000)));
  const [rows, total] = await Promise.all([Promise.all(keys.map(day => store.get(day))), store.get("total")]);
  const shape = (c: UsageCounts) => {
    const delivered = c.readTokens + c.overheadTokens;
    return { ...c, deliveredTokens: delivered, savedTokens: c.baselineMarkdownTokens - delivered };
  };
  return {
    days: keys.map((day, i) => ({ day, ...shape(rows[i] ?? emptyCounts()) })),
    total: shape(total ?? emptyCounts()),
  };
}
