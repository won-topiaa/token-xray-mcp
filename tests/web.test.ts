import { readFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { analyze, fetchHtml } from "../src/core/analyzer.js";
import { assertPublicUrl, isPrivateAddress } from "../src/core/guard.js";
import { DeleteObjectCommand, GetObjectCommand, ListObjectsV2Command, PutObjectCommand } from "@aws-sdk/client-s3";
import { cleanNote, CONSENT_VERSION, MemoryBetaStore, normaliseEmail, S3BetaStore, signupKey } from "../src/web/beta.js";
import { clientAddress, createWebServer, mcpUsage, rateLimiter, setBetaStore, setUsageStore, xray } from "../src/web/server.js";
import { MemoryUsageStore, S3UsageStore, usageSummary } from "../src/web/usage.js";

const html = readFileSync(new URL("./fixtures/sample.html", import.meta.url), "utf8");

describe("public address guard", () => {
  it("blocks private, loopback, link-local, metadata and mapped addresses", () => {
    for (const ip of ["127.0.0.1", "10.1.2.3", "172.31.0.1", "192.168.1.1", "169.254.169.254", "100.64.0.1",
      "0.0.0.0", "::1", "::", "fd00::1", "fe80::1", "::ffff:127.0.0.1", "::ffff:a9fe:a9fe", "64:ff9b::a00:1", "2002::1"]) {
      expect(isPrivateAddress(ip), ip).toBe(true);
    }
    for (const ip of ["93.184.216.34", "8.8.8.8", "2606:4700:4700::1111", "::ffff:8.8.8.8"]) {
      expect(isPrivateAddress(ip), ip).toBe(false);
    }
  });

  it("checks every resolved address, the port and the host name", async () => {
    const resolve = (address: string) => async () => [{ address: "8.8.8.8" }, { address }];
    await expect(assertPublicUrl(new URL("https://example.com/"), resolve("8.8.4.4"))).resolves.toBeUndefined();
    await expect(assertPublicUrl(new URL("https://example.com/"), resolve("10.0.0.1"))).rejects.toThrow(/Private/);
    await expect(assertPublicUrl(new URL("https://example.com:8080/"), resolve("8.8.4.4"))).rejects.toThrow(/ports/);
    await expect(assertPublicUrl(new URL("http://localhost/"), resolve("8.8.4.4"))).rejects.toThrow(/Private/);
    await expect(assertPublicUrl(new URL("http://[::1]/"))).rejects.toThrow(/Private/);
    await expect(assertPublicUrl(new URL("http://169.254.169.254/latest/meta-data/"))).rejects.toThrow(/Private/);
  });

  it("refuses private targets before any request in hosted mode", async () => {
    const before = process.env.TOKEN_XRAY_PUBLIC_ONLY;
    process.env.TOKEN_XRAY_PUBLIC_ONLY = "1";
    try {
      await expect(fetchHtml("http://127.0.0.1:9/")).rejects.toThrow(/ports|Private/);
      await expect(analyze("http://169.254.169.254/latest/meta-data/")).rejects.toThrow(/Private/);
    } finally {
      if (before === undefined) delete process.env.TOKEN_XRAY_PUBLIC_ONLY;
      else process.env.TOKEN_XRAY_PUBLIC_ONLY = before;
    }
  });
});

describe("usage accounting", () => {
  it("ignores failed calls and non-tool messages", () => {
    const delta = mcpUsage(
      [{ jsonrpc: "2.0", id: 1, method: "tools/list" }, { jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "read_sections" } }],
      [{ id: 1, result: { tools: [] } }, { id: 2, result: { isError: true, content: [{ type: "text", text: "Unknown section" }] } }],
      [],
    );
    expect([delta.toolCalls, delta.readCalls, delta.baselineMarkdownTokens]).toEqual([0, 0, undefined]);
  });

  it("credits read_pages with the pages it read, not every candidate it ranked", async () => {
    const candidate = (markdownTokens: number) => ({ url: `u${markdownTokens}`, snapshotHash: "h", markdownTokens, rawTokens: 10 * markdownTokens });
    const receipt = { pagesRead: 1, fullMarkdownTokens: 900, rawTokens: 9000, totalTokens: 300 };
    const delta = mcpUsage(
      { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "read_pages" } },
      { id: 1, result: { content: [{ type: "text", text: "page text" }, { type: "text", text: JSON.stringify(receipt) }] } },
      [candidate(900), candidate(5000), candidate(7000)] as never,
    );
    expect([delta.readCalls, delta.baselineMarkdownTokens, delta.baselineRawTokens]).toEqual([1, 900, 9000]);
  });

  it("keeps read_pages' unread candidates out of a batch's other reads", () => {
    const page = (url: string, markdownTokens: number) => ({ url, snapshotHash: "h", markdownTokens, rawTokens: 10 * markdownTokens });
    const receipt = { pagesRead: 1, fullMarkdownTokens: 900, rawTokens: 9000, totalTokens: 300 };
    const delta = mcpUsage(
      [{ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "read_pages", arguments: { urls: ["a", "b"] } } },
        { jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "read_adaptive", arguments: { url: "c" } } }],
      [{ id: 1, result: { content: [{ type: "text", text: "page text" }, { type: "text", text: JSON.stringify(receipt) }] } },
        { id: 2, result: { content: [{ type: "text", text: "text" }, { type: "text", text: "{}" }] } }],
      [page("a", 900), page("b", 5000), page("c", 400)] as never,
    );
    expect([delta.readCalls, delta.baselineMarkdownTokens, delta.baselineRawTokens]).toEqual([2, 1300, 13000]);
  });

  it("retries a conditional write that lost a race, and keeps a running total", async () => {
    const objects = new Map<string, { body: string; etag: string }>();
    let version = 0;
    let raced = false;
    const send = async (command: GetObjectCommand | PutObjectCommand) => {
      const key = command.input.Key!;
      if (command instanceof GetObjectCommand) {
        const object = objects.get(key);
        if (!object) throw Object.assign(new Error("NoSuchKey"), { name: "NoSuchKey", $metadata: { httpStatusCode: 404 } });
        return { ETag: object.etag, Body: { transformToString: async () => object.body } };
      }
      const input = (command as PutObjectCommand).input;
      const current = objects.get(key);
      if (!raced && key.endsWith("2026-12-19.json")) {
        // Another instance writes first.
        raced = true;
        objects.set(key, { body: JSON.stringify({ toolCalls: 5 }), etag: `"v${++version}"` });
        throw Object.assign(new Error("PreconditionFailed"), { $metadata: { httpStatusCode: 412 } });
      }
      if ((input.IfNoneMatch && current) || (input.IfMatch && current?.etag !== input.IfMatch)) {
        throw Object.assign(new Error("PreconditionFailed"), { $metadata: { httpStatusCode: 412 } });
      }
      objects.set(key, { body: String(input.Body), etag: `"v${++version}"` });
      return {};
    };
    const store = new S3UsageStore("bucket", "usage/test", send);
    await store.add("2026-12-19", { toolCalls: 1, byTool: { read_adaptive: 1 } });
    await store.add("2026-12-19", { toolCalls: 2, byTool: { read_adaptive: 2 } });
    expect((await store.get("2026-12-19"))?.toolCalls).toBe(8);
    expect((await store.get("total"))?.byTool).toEqual({ read_adaptive: 3 });
    expect([...objects.keys()].every(key => key.startsWith("usage/test/"))).toBe(true);
    const summary = await usageSummary(store, 2, new Date("2026-12-19T12:00:00Z"));
    expect(summary.days.map(d => [d.day, d.toolCalls])).toEqual([["2026-12-18", 0], ["2026-12-19", 8]]);
  });
});

describe("client address", () => {
  it("trusts CloudFront's viewer address, not a forwarded-for header the caller can write", () => {
    const socket = { remoteAddress: "169.254.100.1" } as never;
    expect(clientAddress({ headers: { "cloudfront-viewer-address": "1.253.59.138:54915", "x-forwarded-for": "1.2.3.4, 1.253.59.138" }, socket })).toBe("1.253.59.138");
    expect(clientAddress({ headers: { "cloudfront-viewer-address": "2001:db8::7:443" }, socket })).toBe("2001:db8::7");
    expect(clientAddress({ headers: { "x-forwarded-for": "1.2.3.4" }, socket })).toBe("169.254.100.1");
  });
});

describe("rate limiter", () => {
  it("allows the limit per window, then resets", () => {
    const allow = rateLimiter(2, 1000);
    expect([allow("a", 0), allow("a", 1), allow("a", 2), allow("b", 2)]).toEqual([true, true, false, true]);
    expect(allow("a", 1000)).toBe(true);
  });
});

describe("web API", () => {
  it("measures raw, Markdown, outline and the adaptive read through the MCP tools", async () => {
    const result = await xray(html, "What is in the test document?", url => analyze(url));
    expect(result.tokens.raw).toBeGreaterThan(result.tokens.markdown);
    expect(result.tokens.outline).toBeGreaterThan(0);
    expect(result.tokens.read).toBeGreaterThan(0);
    expect(result.tokens.twoStep).toBe(result.tokens.outline + result.tokens.read!);
    expect(result.buckets.map(b => b.bucket)).toContain("main_content");
    expect(result.read?.excerpt).toBeTruthy();
  });

  describe("over HTTP", () => {
    const server = createWebServer();
    let base = "";
    beforeAll(async () => {
      await new Promise<void>(done => server.listen(0, "127.0.0.1", done));
      base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    });
    afterAll(() => new Promise<void>(done => server.close(() => done())));

    const rpc = (body: unknown) => fetch(`${base}/mcp`, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
      body: JSON.stringify(body),
    });

    it("serves the MCP tools statelessly over Streamable HTTP", async () => {
      const init = await rpc({ jsonrpc: "2.0", id: 1, method: "initialize",
        params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "t", version: "1" } } });
      expect(init.status).toBe(200);
      expect((await init.json()).result.serverInfo.name).toBe("token-xray-mcp");
      const list = await rpc({ jsonrpc: "2.0", id: 2, method: "tools/list" });
      const names = (await list.json()).result.tools.map((t: { name: string }) => t.name);
      expect(names).toEqual(expect.arrayContaining(["inspect_outline", "read_sections", "read_adaptive", "rank_pages"]));
      const call = await rpc({ jsonrpc: "2.0", id: 3, method: "tools/call",
        params: { name: "inspect_outline", arguments: { url: html } } });
      expect(JSON.parse((await call.json()).result.content[0].text).totalSections).toBeGreaterThan(0);
      expect((await fetch(`${base}/mcp`)).status).toBe(405);
    });

    it("counts tool calls conservatively and serves the totals", async () => {
      const store = new MemoryUsageStore();
      setUsageStore(store);
      const call = (id: number, name: string, args: Record<string, unknown>) =>
        rpc({ jsonrpc: "2.0", id, method: "tools/call", params: { name, arguments: args } }).then(r => r.json());
      await call(1, "inspect_outline", { url: html });
      await call(2, "read_adaptive", { url: html, query: "What is in the test document?" });
      const usage = await (await fetch(`${base}/api/usage`)).json();
      const t = usage.total;
      expect([t.toolCalls, t.readCalls, t.overheadCalls]).toEqual([2, 1, 1]);
      expect(t.byTool).toEqual({ inspect_outline: 1, read_adaptive: 1 });
      expect(t.overheadTokens).toBeGreaterThan(0);
      expect(t.readTokens).toBeGreaterThan(0);
      // Only the read call brings a baseline: the outline is not credited with a page of its own.
      const page = await analyze(html);
      expect(t.baselineMarkdownTokens).toBe(page.markdownTokens);
      expect(t.deliveredTokens).toBe(t.readTokens + t.overheadTokens);
      expect(usage.days.at(-1).toolCalls).toBe(2);
      expect(usage.days).toHaveLength(30);
      setUsageStore(new MemoryUsageStore());
    });

    it("splits visits and reads by the channel a link names, with unknown names folded into other", async () => {
      const store = new MemoryUsageStore();
      setUsageStore(store);
      const visit = (ref: unknown) => fetch(`${base}/api/visit`, {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ref }) });
      expect((await visit("n8n")).status).toBe(204);
      await visit("N8N");
      await visit("my-spam-key");
      await visit("");
      const read = await fetch(`${base}/mcp?ref=n8n`, {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call",
          params: { name: "read_adaptive", arguments: { url: html, query: "What is in the test document?" } } }),
      });
      expect(read.status).toBe(200);
      await rpc({ jsonrpc: "2.0", id: 2, method: "tools/list" });
      const t = (await (await fetch(`${base}/api/usage`)).json()).total;
      expect(Object.keys(t.bySource).sort()).toEqual(["n8n", "other"]);
      expect(t.bySource.other.visits).toBe(1);
      const n8n = t.bySource.n8n;
      expect([n8n.visits, n8n.mcpRequests, n8n.readCalls]).toEqual([2, 1, 1]);
      expect(n8n.baselineMarkdownTokens).toBe(t.baselineMarkdownTokens);
      expect(n8n.deliveredTokens).toBe(t.deliveredTokens);
      setUsageStore(new MemoryUsageStore());
    });

    it("rejects bad input and private targets on the API", async () => {
      const post = (body: unknown) => fetch(`${base}/api/xray`, { method: "POST", body: JSON.stringify(body) });
      expect((await post({ url: "not a url" })).status).toBe(400);
      expect((await post({ url: "file:///etc/passwd" })).status).toBe(400);
      const blocked = await post({ url: "http://169.254.169.254/latest/meta-data/" });
      expect(blocked.status).toBe(400);
      expect((await blocked.json()).error).toMatch(/Private/);
      expect((await fetch(`${base}/api/health`)).status).toBe(200);
    });

    it("takes beta sign-ups, ignores bots and limits repeats", async () => {
      const store = new MemoryBetaStore();
      setBetaStore(store);
      const post = (body: unknown) => fetch(`${base}/api/beta`, {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      expect((await fetch(`${base}/api/beta`)).status).toBe(405);
      expect((await post({ email: " Ada@Example.COM ", use: "API docs", consent: true, lang: "ko" })).status).toBe(200);
      expect((await post({ email: "ada@example.com", use: "", consent: true, lang: "xx" })).status).toBe(200);
      const bad = await post({ email: "not-an-email", consent: true });
      expect(bad.status).toBe(400);
      expect((await bad.json()).error).toMatch(/valid email/);
      expect((await post({ email: "bob@example.com" })).status).toBe(400);
      // A filled hidden field looks like success to the bot, and nothing is stored.
      expect((await post({ email: "bot@example.com", consent: true, website: "http://spam" })).status).toBe(200);
      expect((await post({ email: "eve@example.com", consent: true })).status).toBe(429);
      const rows = await store.list();
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ email: "ada@example.com", use: "", lang: "en", consent: CONSENT_VERSION });
      setBetaStore(new MemoryBetaStore());
    });
  });
});

describe("beta sign-ups", () => {
  it("accepts ordinary addresses only", () => {
    expect(normaliseEmail(" Ada.Lovelace+beta@Mail.Example.org ")).toBe("ada.lovelace+beta@mail.example.org");
    expect(cleanNote(" docs\u001b[2J\u0007 and\u202e more ")).toBe("docs[2J and more");
    expect(cleanNote("x".repeat(600))).toHaveLength(500);
    for (const bad of ["a\u001b[2J@b.com", "", "a@b", "a@-b.com", "a b@c.com", "<a@b.com>", "a@b..com", `${"a".repeat(65)}@b.com`, 42, undefined]) {
      expect(normaliseEmail(bad)).toBeUndefined();
    }
  });

  it("keeps one record per address in S3, with invites and deletion", async () => {
    const objects = new Map<string, string>();
    const send = async (command: unknown) => {
      const input = (command as { input: { Key?: string; Body?: string; IfNoneMatch?: string; Prefix?: string } }).input;
      if (command instanceof PutObjectCommand) {
        if (input.IfNoneMatch && objects.has(input.Key!)) throw Object.assign(new Error("exists"), { $metadata: { httpStatusCode: 412 } });
        objects.set(input.Key!, input.Body!);
        return {};
      }
      if (command instanceof GetObjectCommand) {
        const body = objects.get(input.Key!);
        if (body === undefined) throw Object.assign(new Error("missing"), { name: "NoSuchKey", $metadata: { httpStatusCode: 404 } });
        return { Body: { transformToString: async () => body } };
      }
      if (command instanceof ListObjectsV2Command) {
        return { Contents: [...objects.keys()].filter(key => key.startsWith(input.Prefix!)).map(Key => ({ Key })) };
      }
      if (command instanceof DeleteObjectCommand) {
        objects.delete(input.Key!);
        return {};
      }
      throw new Error("unexpected command");
    };
    const store = new S3BetaStore("bucket", "beta/test", send as never);
    const first = new Date("2026-12-19T01:00:00Z");
    expect(await store.save({ email: "ada@example.com", use: "docs", lang: "ko" }, first)).toBe("new");
    expect(await store.markInvited("ada@example.com", new Date("2026-12-19T02:00:00Z"))).toBe(true);
    expect(await store.save({ email: "ada@example.com", use: "more docs", lang: "ko" }, new Date("2026-12-19T03:00:00Z"))).toBe("updated");
    expect(await store.save({ email: "bob@example.com", use: "", lang: "en" }, new Date("2026-12-19T04:00:00Z"))).toBe("new");
    // The key is a hash: no address appears in an object name.
    expect([...objects.keys()]).toContain(`beta/test/${signupKey("ada@example.com")}.json`);
    expect([...objects.keys()].join()).not.toContain("@");
    const rows = await store.list();
    expect(rows.map(r => r.email)).toEqual(["ada@example.com", "bob@example.com"]);
    expect(rows[0]).toMatchObject({ use: "more docs", createdAt: first.toISOString(), invitedAt: "2026-12-19T02:00:00.000Z" });
    expect(await store.remove("bob@example.com")).toBe(true);
    expect(await store.remove("bob@example.com")).toBe(false);
    expect(await store.markInvited("nobody@example.com")).toBe(false);
    expect((await store.list()).map(r => r.email)).toEqual(["ada@example.com"]);
  });
});
