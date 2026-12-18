import { readFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { analyze, fetchHtml } from "../src/core/analyzer.js";
import { assertPublicUrl, isPrivateAddress } from "../src/core/guard.js";
import { createWebServer, rateLimiter, xray } from "../src/web/server.js";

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

    it("rejects bad input and private targets on the API", async () => {
      const post = (body: unknown) => fetch(`${base}/api/xray`, { method: "POST", body: JSON.stringify(body) });
      expect((await post({ url: "not a url" })).status).toBe(400);
      expect((await post({ url: "file:///etc/passwd" })).status).toBe(400);
      const blocked = await post({ url: "http://169.254.169.254/latest/meta-data/" });
      expect(blocked.status).toBe(400);
      expect((await blocked.json()).error).toMatch(/Private/);
      expect((await fetch(`${base}/api/health`)).status).toBe(200);
    });
  });
});
