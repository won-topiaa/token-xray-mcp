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

  it.each(["markdown", "json"])("enforces an exact %s payload budget and reports omissions", async mode => {
    const url = `<main><h1>Budget</h1><p>${"large ".repeat(120)}</p><h2>Small A</h2><p>alpha</p>
      <h2>Small B</h2><p>beta</p></main>`;
    const outline = await call("inspect_outline", { url });
    const ids = outline.sections.map((s: { id: string }) => s.id);
    const limited = await call("read_sections", { url, sectionIds: ids, maxTokens: 1, mode });
    expect(limited.receipt.deliveredTokens).toBeLessThanOrEqual(1);
    expect(limited.receipt.omittedSectionIds).toEqual(ids);
  });

  it("keeps a higher-ranked section and skips a later section that exceeds the remaining budget", async () => {
    const url = `<title>Budget order</title><main><h1>Overview</h1><p>small item</p>
      <h2>Large detail</h2><p>${"large ".repeat(200)}</p></main>`;
    const outline = await call("inspect_outline", { url });
    const ids = outline.sections.map((s: { id: string }) => s.id);
    const first = await call("read_sections", { url, sectionIds: [ids[0]] });
    const limited = await call("read_sections", { url, sectionIds: ids, maxTokens: first.receipt.deliveredTokens });
    expect(limited.sections).toBe(first.sections);
    expect(limited.receipt.omittedSectionIds).toEqual(ids.slice(1));
    expect(limited.receipt.deliveredTokens).toBe(first.receipt.deliveredTokens);
  });

  it("returns the same ranked Markdown in a single call, with the exact body count and omissions", async () => {
    const url = `<main><h2>Subject Alpha</h2><p>short.</p>
      <h2>Subject Beta</h2><p>${"long ".repeat(120)}</p></main>`;
    const query = "subject";
    const maxTokens = 16;
    const outline = await call("inspect_outline", { url, query, maxSections: 5 });
    const old = await call("read_sections", { url, maxTokens, snapshotHash: outline.snapshotHash,
      sectionIds: outline.sections.map((s: { id: string }) => s.id) });
    const result = await client.callTool({ name: "read_relevant", arguments: { url, query, maxTokens } });
    expect(result.isError).not.toBe(true);
    expect(result.content).toEqual([
      { type: "text", text: old.sections },
      { type: "text", text: expect.any(String) },
    ]);
    if (!Array.isArray(result.content) || result.content[1]?.type !== "text") throw new Error("Missing receipt");
    const receipt = JSON.parse(String(result.content[1].text));
    expect(receipt).toMatchObject({ deliveredTokens: countTokens(old.sections), matchedSections: 2,
      returnedSections: 1, omittedSectionIds: old.receipt.omittedSectionIds });
  });

  it("reports zero matches without returning unrelated content", async () => {
    const url = "<main><h1>Overview</h1><p>Unrelated prose.</p></main>";
    const result = await client.callTool({ name: "read_relevant", arguments: { url, query: "xylophonium" } });
    expect(result.isError).not.toBe(true);
    if (!Array.isArray(result.content) || result.content[1]?.type !== "text") throw new Error("Missing receipt");
    expect(result.content[0]).toEqual({ type: "text", text: "" });
    expect(JSON.parse(String(result.content[1].text))).toMatchObject({
      matchedSections: 0, returnedSections: 0, deliveredTokens: 0,
    });
  });

  it("matches paraphrased questions to technical terminology", async () => {
    const url = `<main><h1>Picture</h1><h2>Usage notes</h2>
      <p>The user agent examines each source's srcset, media, and type attributes to choose a matching image.</p>
      <h2>References</h2><p>More about images and links.</p></main>`;
    const result = await call("inspect_outline", {
      url, query: "What fields does a browser evaluate to choose a suitable source?", maxSections: 2,
    });
    expect(result.sections[0].heading).toBe("Usage notes");
  });

  it("treats ordinary JavaScript property names as literal search terms", async () => {
    const url = "<main><h1>Constructor</h1><p>The constructor creates a new observer.</p></main>";
    const result = await call("inspect_outline", { url, query: "What does the constructor do?" });
    expect(result.sections[0].heading).toBe("Constructor");
  });

  it("omits image links by default and requires the same image mode when reusing an outline snapshot", async () => {
    const url = `<main><h1>Connector</h1><img src="/diagram.svg" alt="Port one is left of port two">
      <p>Use port one first.</p></main>`;
    const outline = await call("inspect_outline", { url });
    expect(await call("read_sections", { url, sectionIds: outline.sections.map((s: { id: string }) => s.id),
      snapshotHash: outline.snapshotHash })).toMatchObject({ sections: expect.not.stringContaining("diagram.svg") });
    await expect(client.callTool({ name: "read_sections", arguments: { url, includeImageLinks: true,
      sectionIds: outline.sections.map((s: { id: string }) => s.id), snapshotHash: outline.snapshotHash } }))
      .resolves.toMatchObject({ isError: true });
    const linked = await client.callTool({ name: "read_relevant",
      arguments: { url, query: "port one", includeImageLinks: true } });
    expect(linked.isError).not.toBe(true);
    if (!Array.isArray(linked.content) || linked.content[0]?.type !== "text") throw new Error("Missing Markdown response");
    expect(linked.content[0].text).toContain("diagram.svg");
    expect(linked.content[0].text).toContain("Port one is left of port two");
  });
});
