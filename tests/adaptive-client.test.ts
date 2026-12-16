import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { readAdaptive } from "../src/client/adaptive.js";
import { analyzeFetched, countTokens } from "../src/core/analyzer.js";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("adaptive client", () => {
  it("uses full Markdown and makes no MCP call when selection saves less than the overhead", async () => {
    const url = "https://example.test/guide";
    const html = `<main><h1>Needle</h1><p>${"A compact guide for readers. ".repeat(8)}</p></main>`;
    const fetch = vi.fn(async () => new Response(html));
    vi.stubGlobal("fetch", fetch);
    const callTool = vi.spyOn(Client.prototype, "callTool");

    const result = await readAdaptive(url, { query: "Needle" });

    expect(fetch).toHaveBeenCalledTimes(1);
    expect(callTool).not.toHaveBeenCalled();
    expect(result).toMatchObject({ strategy: "full", reason: "full-no-costlier" });
    expect(result.receipt.rankedMarkdownTokens).toBe(result.receipt.fullMarkdownTokens);
    expect(result.receipt.selectedCostTokens).toBe(countTokens(result.markdown));
    expect(result.receipt.selectedCostTokens).toBeLessThan(result.receipt.rankedRoundTripTokens);
  });

  it("reads the whole page for Nth-item and summary questions unless an explicit budget forbids it", async () => {
    const html = "<main><h1>Guide</h1>" + Array.from({ length: 30 }, (_, i) =>
      `<h2>Part ${i}</h2><p>${"Detail sentence for this part. ".repeat(60)}</p><ol><li>Alpha ${i}</li><li>Beta ${i}</li></ol>`).join("") + "</main>";
    const report = analyzeFetched({ html, url: "https://example.test/long", partial: false });
    expect(report.markdownTokens).toBeGreaterThan(8000);
    const callTool = vi.spyOn(Client.prototype, "callTool");
    for (const query of ["Summarize this page", "What is the second item in the list under Part 3?"]) {
      const result = await readAdaptive(report, { query });
      expect(result).toMatchObject({ strategy: "full", reason: "intent-needs-full-page", markdown: report.markdown });
    }
    expect(callTool).not.toHaveBeenCalled();
    const section = await readAdaptive(report, { query: "What is the third top-level section about?" });
    expect(section.strategy).toBe("sections");
    const capped = await readAdaptive(report, { query: "Summarize this page", maxTokens: 2000 });
    expect(capped.strategy).toBe("sections");
    expect(capped.receipt.deliveredTokens).toBeLessThanOrEqual(2000);
  });

  it("uses one call for cheaper sections and counts the actual serialized tool exchange", async () => {
    const url = "https://example.test/guide";
    const html = `<main><h1>Guide</h1><p>${"General background. ".repeat(220)}</p>
      <h2>Needle</h2><p>The exact value is <code>"C:\\자료"</code>.</p></main>`;
    const fetch = vi.fn(async () => new Response(html));
    vi.stubGlobal("fetch", fetch);
    const send = vi.spyOn(InMemoryTransport.prototype, "send");

    const result = await readAdaptive(url, { query: "Needle" });

    expect(fetch).toHaveBeenCalledTimes(1);
    expect(result).toMatchObject({ strategy: "sections", reason: "sections-cheaper" });
    expect(result.markdown).toContain('"C:\\자료"');
    expect(result.markdown).not.toContain("General background");
    const messages = send.mock.calls.map(([message]) => message);
    const requests = messages.filter(message => "method" in message && message.method === "tools/call");
    expect(requests).toHaveLength(1);
    expect(messages.some(message => "method" in message && message.method === "tools/list")).toBe(false);
    const request = requests[0];
    if (!("id" in request)) throw new Error("Missing tool request ID");
    const response = messages.find(message => "result" in message && message.id === request.id);
    expect(response).toBeDefined();
    const wireTokens = countTokens(JSON.stringify(request)) + countTokens(JSON.stringify(response));
    expect(result.receipt.rankedRoundTripTokens).toBe(wireTokens);
    expect(result.receipt.selectedCostTokens).toBe(wireTokens);
    expect(wireTokens).toBeLessThan(result.receipt.fullMarkdownTokens);
  });

  it("does not deliver an over-budget full page, even when it would cost less", async () => {
    const html = `<main><h2>Needle</h2><p>${"feature ".repeat(110)}</p>
      <h2>Background</h2><p>${"details ".repeat(100)}</p></main>`;
    const report = analyzeFetched({ url: "https://example.test/doc", html, partial: false });
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);

    const result = await readAdaptive(report, { query: "Needle", maxTokens: 130 });

    expect(fetch).not.toHaveBeenCalled();
    expect(result).toMatchObject({ strategy: "sections", reason: "full-over-budget" });
    expect(result.receipt.fullMarkdownTokens).toBeLessThan(result.receipt.rankedRoundTripTokens);
    expect(result.receipt.deliveredTokens).toBeLessThanOrEqual(130);
    await expect(readAdaptive(report, { query: "Needle", maxTokens: 10 })).rejects.toThrow(/payload budget/);
  });

  it("uses the available full text when ranking finds nothing and preserves the partial flag", async () => {
    const html = `<main><h1>Guide</h1><p>${"Some wording the ranking does not recognize. ".repeat(80)}</p></main>`;
    const report = analyzeFetched({ url: "https://example.test/doc", html, partial: true });
    const callTool = vi.spyOn(Client.prototype, "callTool");

    const result = await readAdaptive(report, { query: "xylophonium" });

    expect(result).toMatchObject({ strategy: "full", reason: "no-ranked-content", markdown: report.markdown,
      receipt: { rankedMarkdownTokens: 0, partial: true } });
    expect(callTool).not.toHaveBeenCalled();
  });
});
