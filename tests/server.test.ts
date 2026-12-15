import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createServer } from "../src/mcp/server.js";
import { countTokens } from "../src/core/tokens.js";

describe("section tools", () => {
  let client: Client;
  let server: ReturnType<typeof createServer>;
  beforeEach(async () => {
    const [c, s] = InMemoryTransport.createLinkedPair();
    server = createServer();
    client = new Client({ name: "test", version: "1" });
    await Promise.all([client.connect(c), server.connect(s)]);
  });
  afterEach(async () => { await client.close(); await server.close(); });
  async function call(name: string, args: Record<string, unknown>) {
    const result = await client.callTool({ name, arguments: args });
    const text = Array.isArray(result.content) && result.content[0]?.text;
    if (result.isError || typeof text !== "string") throw new Error(String(text));
    if (name === "read_sections") expect(result._meta?.responseTextTokens).toBe(countTokens(text));
    return JSON.parse(text);
  }
  it("pages without omissions and finds a late body term without a heading hint", async () => {
    const url = "<main>" + Array.from({ length: 60 }, (_, i) =>
      `<h2>Entry ${i}</h2><p>Value ${i === 55 ? "needle" : i}</p>`).join("") + "</main>";
    let page = await call("inspect_outline", { url });
    expect(countTokens(JSON.stringify(page))).toBeLessThanOrEqual(150);
    expect(page.totalSections).toBe(60);
    const ids = page.sections.map((s: { id: string }) => s.id);
    while (page.nextOffset !== null) {
      page = await call("inspect_outline", { url, offset: page.nextOffset, maxSections: 25, snapshotHash: page.snapshotHash });
      ids.push(...page.sections.map((s: { id: string }) => s.id));
    }
    expect(new Set(ids).size).toBe(60);
    const hit = await call("inspect_outline", { url, query: "needle" });
    expect(hit.sections.map((s: { heading: string }) => s.heading)).toEqual(["Entry 55"]);
    await expect(call("read_sections", { url: url.replace("needle", "changed"),
      sectionIds: [hit.sections[0].id], snapshotHash: hit.snapshotHash })).rejects.toThrow(/changed/i);
  });
  it.each(["markdown", "json"])("counts actual selected %s output even on short pages", async mode => {
    const url = "<main><h2>A</h2><p>한글</p><h2>B</h2><p>omit me</p><h2>C</h2><p>🌍</p></main>";
    const args = { url, mode, sectionIds: ["s2", "s0"] };
    const { sections, receipt } = await call("read_sections", args);
    const delivered = typeof sections === "string" ? sections : JSON.stringify(sections);
    expect(delivered).not.toContain("omit me");
    expect(delivered.indexOf("🌍")).toBeLessThan(delivered.indexOf("한글"));
    expect(receipt.deliveredTokens).toBe(countTokens(delivered));
    if (mode === "markdown") expect(sections).toBe("## C\n\n🌍\n\n## A\n\n한글");
    else expect(receipt.savedVsMarkdownPct).toBeLessThan(0);
    await expect(call("read_sections", { ...args, sectionIds: ["s0", "missing"] })).rejects.toThrow(/Unknown section/);
  });

  it("finds formatted headings by their visible text", async () => {
    const url = "<title>Identity</title><main><h1>Identity</h1><h2>When is <em>identity</em> safe?</h2><p>Use caution.</p></main>";
    const outline = await call("inspect_outline", { url, query: "When is identity safe?" });
    expect(outline.sections[0].heading).toBe("When is identity safe?");
    const read = await call("read_sections", { url, sectionIds: [outline.sections[0].id], snapshotHash: outline.snapshotHash });
    expect(read.sections).toContain("Use caution.");
  });
});
