import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createServer, positionalIntent, savedLine, serverInstructions, stemOf, summaryIntent, withWholeSections } from "../src/mcp/server.js";
import type { XRayReport } from "../src/core/analyzer.js";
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

  it("tells the agent what each read saved, in one sentence", async () => {
    expect(client.getInstructions()).toBe(serverInstructions);
    const url = "<main>" + Array.from({ length: 30 }, (_, i) =>
      `<h2>Topic ${i}</h2><p>${i === 7 ? "The retry limit is five attempts." : "Filler text about other settings. ".repeat(20)}</p>`).join("") + "</main>";
    const read = await client.callTool({ name: "read_adaptive", arguments: { url, query: "What is the retry limit?" } });
    const content = read.content as { text: string }[];
    const receipt = JSON.parse(content[1].text);
    expect(receipt.deliveredTokens).toBeLessThan(receipt.fullMarkdownTokens);
    expect(receipt.summary).toBe(savedLine(receipt.fullMarkdownTokens, receipt.deliveredTokens));
    expect(receipt.summary).toMatch(/^Token X-Ray: [\d,]+ → [\d,]+ tokens \(−\d+%\)$/);
  });

  it("keeps the saving line short", () => {
    expect(savedLine(5_400, 1_103)).toBe("Token X-Ray: 5,400 → 1,103 tokens (−80%)");
    expect(savedLine(2_000, 2_000)).toBe("Token X-Ray: 2,000 → 2,000 tokens (±0%)");
    expect(savedLine(100, 120)).toBe("Token X-Ray: 100 → 120 tokens (+20%)");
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

  it("automatically returns the full page for position and summary intents", async () => {
    const url = `<main><h1>Guide</h1><h2>Background</h2><p>Distinctive background details.</p>
      <h2>Checklist</h2><ol><li>First instruction.</li><li>Second instruction.</li></ol>
      <h2>References</h2><p>Source list.</p></main>`;
    for (const [query, intent] of [
      ["What is the second item in the checklist?", "positional"],
      ["Summarize this page.", "summary"],
    ]) {
      const result = await client.callTool({ name: "read_adaptive", arguments: { url, query } });
      expect(result.isError).not.toBe(true);
      if (!Array.isArray(result.content) || result.content[0]?.type !== "text" || result.content[1]?.type !== "text") {
        throw new Error("Missing adaptive response");
      }
      expect(result.content[0].text).toContain("Distinctive background details");
      expect(result.content[1].text).toContain(`"strategy":"${intent === "summary" ? "body" : "full"}"`);
      expect(result.content[1].text).toContain(`"intent":"${intent}"`);
      if (intent === "summary") {
        expect(result.content[0].text).not.toContain("Source list");
        expect(result.content[1].text).toContain(`"omittedSections":["References"]`);
      }
    }
  });

  it("returns the full page for section-position questions even when one section would save tokens", async () => {
    const prose = (word: string) => `<p>${`${word} covers its own part of the setup in some detail. `.repeat(40)}</p>`;
    const url = `<main><h1>Guide</h1><h2>Install</h2>${prose("Install")}<h2>Configure</h2>${prose("Configure")}
      <h2>Deploy</h2>${prose("Deploy")}<h2>Monitor</h2>${prose("Monitor")}</main>`;
    const result = await client.callTool({ name: "read_adaptive",
      arguments: { url, query: "What is the heading of the third H2 section, and what is its main point?", minSavedTokens: 0 } });
    if (!Array.isArray(result.content) || result.content[0]?.type !== "text" || result.content[1]?.type !== "text") {
      throw new Error("Missing adaptive response");
    }
    expect(result.content[0].text).not.toContain("Page outline");
    expect(result.content[0].text).toContain("Install covers");
    expect(JSON.parse(result.content[1].text)).toMatchObject({ strategy: "full", reason: "section-position-needs-full-page",
      intent: "positional", structure: "section" });
  });

  it("allows callers to declare a summary when the wording is not recognized", async () => {
    const url = `<main><h1>React state</h1><h2>Organizing</h2><p>Group related state together.</p>
      <h2>Updating</h2><p>Replace state objects rather than mutating them.</p>
      <h2>Sharing</h2><p>Lift state to the closest common parent.</p>
      <h2>References</h2><p>Official React documentation.</p></main>`;
    const query = "What are the page’s main recommendations for organizing, updating, and sharing state in React?";
    const automatic = await client.callTool({ name: "read_adaptive", arguments: { url, query, maxSections: 1, minSavedTokens: 0 } });
    const declared = await client.callTool({ name: "read_adaptive", arguments: { url, query, maxSections: 1, intent: "summary" } });
    expect(automatic.isError).not.toBe(true);
    expect(declared.isError).not.toBe(true);
    if (!Array.isArray(automatic.content) || automatic.content[0]?.type !== "text"
      || !Array.isArray(declared.content) || declared.content[0]?.type !== "text" || declared.content[1]?.type !== "text") {
      throw new Error("Missing adaptive response");
    }
    expect(automatic.content[0].text).not.toContain("Lift state to the closest common parent");
    expect(declared.content[0].text).toContain("Lift state to the closest common parent");
    expect(declared.content[0].text).not.toContain("Official React documentation");
    expect(declared.content[1].text).toContain(`"strategy":"body"`);
    expect(declared.content[1].text).toContain(`"intent":"summary"`);
  });

  it.each([
    "How would you explain this page as a whole to a new reader?",
    "How does the page explain deployment: what starts a rollout, how is completion checked, what does rollback restore, and when can replicas be changed?",
  ])("recognizes implicit whole-page questions: %s", async query => {
    const url = `<main><h1>Deployment guide</h1>
      <h2>Starting a rollout</h2><p>A changed pod template starts a rollout.</p>
      <h2>Checking progress</h2><p>The rollout completes when all desired replicas are available.</p>
      <h2>Rollback and scaling</h2><p>Rollback restores the previous template; replicas can be changed manually.</p>
      <h2>References</h2><p>Official deployment documentation.</p></main>`;
    const result = await client.callTool({ name: "read_adaptive", arguments: { url, query, maxSections: 1 } });
    expect(result.isError).not.toBe(true);
    if (!Array.isArray(result.content) || result.content[0]?.type !== "text" || result.content[1]?.type !== "text") {
      throw new Error("Missing implicit summary response");
    }
    expect(result.content[0].text).toContain("A changed pod template starts a rollout.");
    expect(result.content[0].text).toContain("replicas can be changed manually.");
    expect(result.content[0].text).not.toContain("Official deployment documentation");
    expect(result.content[1].text).toContain(`"intent":"summary"`);
    expect(result.content[1].text).toContain(`"strategy":"body"`);
  });

  it.each([
    "Summarize this page and include its sources.",
    "Summarize this page and cite the evidence.",
    "이 페이지를 요약하고 출처를 알려줘.",
  ])("keeps references when a summary asks for sources: %s", async query => {
    const url = `<main><h1>Guide</h1><h2>Main point</h2><p>Useful information.</p>
      <h2>References</h2><p>Primary source.</p></main>`;
    const result = await client.callTool({ name: "read_adaptive",
      arguments: { url, query } });
    expect(result.isError).not.toBe(true);
    if (!Array.isArray(result.content) || result.content[0]?.type !== "text" || result.content[1]?.type !== "text") {
      throw new Error("Missing source-aware summary");
    }
    expect(result.content[0].text).toContain("Primary source");
    expect(result.content[1].text).toContain(`"strategy":"full"`);
  });

  it("sends the whole page when the selected sections already make up most of it", async () => {
    const part = (topic: string) => `<p>${Array.from({ length: 30 }, (_, i) => `Send a message to ${topic} when you need help ${i}.`).join(" ")}</p>`;
    const url = `<main><h1>Quick start</h1><h2>Channels</h2>${part("a channel")}<h2>Direct messages</h2>${part("one person")}
      <h2>Huddles</h2>${part("a huddle")}<h2>Formatting</h2><p>Bold important items and use bullet points.</p></main>`;
    const result = await client.callTool({ name: "read_adaptive", arguments: { url, query: "How do I send a message?" } });
    if (!Array.isArray(result.content) || result.content[0]?.type !== "text" || result.content[1]?.type !== "text") {
      throw new Error("Missing adaptive response");
    }
    expect(result.content[0].text).toContain("Bold important items");
    expect(JSON.parse(result.content[1].text)).toMatchObject({ strategy: "full", reason: "selection-covers-most-of-page" });
  });

  it("keeps ordinary reads selective and respects an explicit full-page token cap", async () => {
    const url = `<main><h1>Guide</h1><h2>Background</h2><p>${"unrelated detail ".repeat(100)}</p>
      <h2>Checklist</h2><ol><li>First instruction.</li><li>Second instruction.</li></ol></main>`;
    const selected = await client.callTool({ name: "read_adaptive", arguments: { url, query: "What does the checklist say?", minSavedTokens: 0 } });
    expect(selected.isError).not.toBe(true);
    if (!Array.isArray(selected.content) || selected.content[0]?.type !== "text") throw new Error("Missing adaptive response");
    expect(selected.content[0].text).not.toContain("unrelated detail");
    // By default a selection that saves fewer than 1,000 tokens is not worth leaving the rest of the page out.
    const small = await client.callTool({ name: "read_adaptive", arguments: { url, query: "What does the checklist say?" } });
    if (!Array.isArray(small.content) || small.content[0]?.type !== "text" || small.content[1]?.type !== "text") {
      throw new Error("Missing adaptive response");
    }
    expect(small.content[0].text).toContain("unrelated detail");
    expect(JSON.parse(small.content[1].text)).toMatchObject({ strategy: "full", reason: "sections-save-too-little" });

    const capped = await client.callTool({ name: "read_adaptive", arguments: {
      url, query: "What is the second item in the checklist?", maxTokens: 1,
    } });
    expect(capped.isError).not.toBe(true);
    if (!Array.isArray(capped.content) || capped.content[0]?.type !== "text" || capped.content[1]?.type !== "text") {
      throw new Error("Missing capped adaptive response");
    }
    expect(capped.content[0].text).not.toContain("unrelated detail");
    expect(capped.content[1].text).toContain(`"reason":"full-page-exceeds-maxTokens"`);
    expect(capped.content[1].text).toContain(`"fullPageRecommended":true`);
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

  it("ranks distinct query concepts to retain multi-part runtime evidence", async () => {
    const url = `<main><h1>TypeScript handbook</h1>
      <h2>Types for Tooling</h2><p>The type-checker can provide error messages and code completion as you type in an editor.</p>
      <h2>Static type-checking</h2><p>The checker analyzes static types and reports errors.</p>
      <h2>Explicit Types</h2><p>Types help the editor suggest properties and catch errors.</p>
      <h2>Strictness</h2><p>Strict checking catches type errors in a program.</p>
      <h2>Compiler</h2><p>The compiler checks types and emits JavaScript code.</p>
      <h2>Erased Types</h2><p>Type annotations never change the runtime behavior of your program.</p></main>`;
    const result = await client.callTool({ name: "read_relevant", arguments: { url,
      query: "What can the TypeScript checker provide as you type in an editor, and what effect do type annotations have when the program runs?" } });
    expect(result.isError).not.toBe(true);
    expect(result.content[0]).toMatchObject({ type: "text" });
    expect((result.content[0] as { text: string }).text).toContain("Type annotations never change the runtime behavior");
    expect((result.content[0] as { text: string }).text).toContain("error messages and code completion");
  });

  it("ranks exception language for meeting-calendar questions", async () => {
    const calendarEntries = Array.from({ length: 8 }, (_, i) =>
      `<h2>Meeting calendar ${i + 1}</h2><p>The March, June, September, and November meetings are associated with a Summary of Economic Projections.</p>`).join("");
    const url = `<main><h1>Federal Open Market Committee</h1>${calendarEntries}
      <h2>Calendar qualification</h2><p>The March, June, September, and November meetings are associated with a Summary of Economic Projections unless otherwise decided by the Committee.</p></main>`;
    const result = await client.callTool({ name: "read_relevant", arguments: { url,
      query: "What could change whether a starred 2027 meeting is associated with a Summary of Economic Projections?" } });
    expect(result.isError).not.toBe(true);
    expect((result.content[0] as { text: string }).text).toContain("unless otherwise decided by the Committee");
  });

  it("ranks failure and lending language for QE demand questions", async () => {
    const distractors = Array.from({ length: 8 }, (_, i) =>
      `<h2>QE discussion ${i + 1}</h2><p>Quantitative easing can affect demand and banks through monetary policy.</p>`).join("");
    const url = `<main><h1>Quantitative easing</h1>${distractors}
      <h2>Risks and side-effects</h2><p>QE can fail to spur demand if banks remain reluctant to lend money to businesses and households.</p></main>`;
    const result = await client.callTool({ name: "read_relevant", arguments: { url,
      query: "What behavior by commercial banks can prevent quantitative easing from stimulating demand?" } });
    expect(result.isError).not.toBe(true);
    expect((result.content[0] as { text: string }).text).toContain("banks remain reluctant to lend");
  });

  it("prioritizes named entities in body sections over matching reference back matter", async () => {
    const history = Array.from({ length: 8 }, (_, i) =>
      `<h2>Gold standard history ${i + 1}</h2><p>Gold reserves and currency policy shaped the standard.</p>`).join("");
    const references = `<h2>References</h2><p>${"Zimbabwe ZiG 2024 gold reserves independent audits. ".repeat(1200)}</p>`;
    const url = `<main><h1>Gold standard</h1>${history}
      <h2>Reintroduction</h2><p>In 2024, Zimbabwe introduced the ZiG as a gold-backed currency.</p>${references}</main>`;
    const result = await client.callTool({ name: "read_relevant", arguments: { url,
      query: "When Zimbabwe introduced the ZiG in 2024, how often were independent audits of its gold reserves required?" } });
    expect(result.isError).not.toBe(true);
    expect((result.content[0] as { text: string }).text).toContain("Zimbabwe introduced the ZiG");
    expect((result.content[0] as { text: string }).text).not.toContain("## References");
  });

  it("matches caveat questions to definition qualifications", async () => {
    const distractors = Array.from({ length: 8 }, (_, i) =>
      `<h2>Mortgage data ${i + 1}</h2><p>Subprime mortgages accounted for a share of new originations.</p>`).join("");
    const url = `<main><h1>Financial crisis</h1>${distractors}
      <h2>Subprime lending</h2><p>Depending on how "subprime" mortgages are defined, they remained below 10% of all mortgage originations until 2004.</p>
      <h2>References</h2><p>${"Subprime mortgages, originations, reported share, mortgage caveat. ".repeat(500)}</p></main>`;
    const result = await client.callTool({ name: "read_relevant", arguments: { url,
      query: "What caveat does the page give about the reported share of new mortgages classified as subprime?" } });
    expect(result.isError).not.toBe(true);
    expect((result.content[0] as { text: string }).text).toContain("Depending on how");
  });

  it("uses a compact reference section when it contains the queried named entity", async () => {
    const url = `<main><h1>InferenceX analysis</h1>
      <h2>Results</h2><p>The analysis compares energy use across models.</p>
      <h2>References</h2><p>B300 data from December 1, 2026, was used for the InferenceX analysis.</p></main>`;
    const result = await client.callTool({ name: "read_relevant", arguments: { url,
      query: "What date were the B300 data from for the InferenceX analysis?" } });
    expect(result.isError).not.toBe(true);
    expect((result.content[0] as { text: string }).text).toContain("December 1, 2026");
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

  async function relevant(url: string, query: string, extra: Record<string, unknown> = {}) {
    const result = await client.callTool({ name: "read_relevant", arguments: { url, query, ...extra } });
    if (result.isError || !Array.isArray(result.content)) throw new Error(JSON.stringify(result.content));
    return { text: String(result.content[0].text), receipt: JSON.parse(String(result.content[1].text)) };
  }

  it("adds the best-matching lines of sections it did not send, and the subsections of an intro-only heading", async () => {
    const filler = (word: string) => `<p>${`${word} explains a separate part of the pipeline setup in detail. `.repeat(30)}</p>`;
    const url = `<main><h1>Jobs</h1><h2>Create a job</h2>${filler("Creating")}<h2>Agents</h2>${filler("Agents")}
      <h2>Plugin commands</h2>${filler("Plugin service commands")}<h2>Containers</h2>${filler("Containers")}<p>Only build steps can define commands. You cannot use commands with plugins or services.</p>
      <h2>Limits</h2><p>This section lists the limits.</p><h3>Max jobs per block</h3><p>A block can have up to 50 jobs. This limit is not configurable.</p>
      <h2>Artifacts</h2>${filler("Artifacts")}</main>`;
    const limits = await relevant(url, "What are the limits?", { maxSections: 1 });
    expect(limits.text).toMatch(/^## Limits\n\nThis section lists the limits\.\n\n### Max jobs per block\n\nA block can have up to 50 jobs\./);
    const plugins = await relevant(url, "Can a plugin step or a service define commands?", { maxSections: 1 });
    expect(plugins.text).toContain("Other lines on this page that match the question");
    expect(plugins.text).toContain("Only build steps can define commands. You cannot use commands with plugins or services.");
  });

  it("answers ordinal questions from the numbered list, not from bullet lists or topic-free ranking", async () => {
    const url = `<main><h2>Remember</h2><ul><li>Stay calm.</li><li>Ask someone you trust.</li></ul>
      <h2>About us</h2><p>Warning signs appear in many places.</p>
      <h2>Spot fraud</h2><ol><li>Unregistered entity.</li><li>Spelling errors in solicitations.</li></ol></main>`;
    const { text, receipt } = await relevant(url, "What warning sign does the second item in the numbered checklist identify?");
    expect(text.indexOf("Spelling errors")).toBeGreaterThanOrEqual(0);
    expect(text.indexOf("Spelling errors")).toBeLessThan(text.indexOf("Stay calm") === -1 ? Infinity : text.indexOf("Stay calm"));
    expect(receipt).toMatchObject({ intent: "positional", position: 2, structure: "list" });
  });

  it("resolves section and Korean ordinal questions by document order", async () => {
    const url = `<main><h1>Guide</h1><p>Intro.</p><h2>Recommended Stories</h2><ul><li>Other news</li></ul><h2>Install</h2><p>Run the installer.</p><h2>Configure</h2><p>Edit the file.</p>
      <h3>Advanced</h3><p>Tune the cache.</p>
      <h2>Deploy</h2><ol><li>Build.</li><li>Upload.</li><li>Verify the health check.</li></ol>
      <h2>Topics</h2><ul><li>Other guides</li></ul><h2>Submit correction</h2><p>Report a documentation issue.</p></main>`;
    const second = await relevant(url, "What does the second section say?");
    expect(second.text).toMatch(/^Page outline \(top-level sections in order\): 1\. Install; 2\. Configure; 3\. Deploy\nSelected: section 2 of 3, H2 "Configure"\.\n\n## Configure[\s\S]*Tune the cache\.$/);
    expect(second.receipt.deliveredTokens).toBe(countTokens(second.text));
    const explicitH2 = await relevant(url, "What is the heading of the last H2 section below the page title, and what does it explain?");
    expect(explicitH2.text).toMatch(/^Page outline \(top-level sections in order\): 1\. Install; 2\. Configure; 3\. Deploy\nSelected: section 3 of 3, H2 "Deploy"\.\n\n## Deploy/);
    expect(explicitH2.receipt).toMatchObject({ intent: "positional", position: "last", structure: "section", headingLevel: 2 });
    const missing = await relevant(url, "What is the fourth H2 section below the page title?");
    expect(missing.text).toContain("Report a documentation issue.");
    expect(missing.receipt).toMatchObject({ intent: "positional", position: 4, headingLevel: 2,
      strategy: "full", reason: "section-position-needs-full-page" });
    const korean = await relevant(url, "배포의 마지막 단계는 무엇인가요?");
    expect(korean.text).toContain("Verify the health check");
    expect(korean.receipt).toMatchObject({ intent: "positional", position: "last" });
    expect((await relevant(url, "When was the first release?")).receipt.intent).toBeUndefined();
    expect((await relevant(url, "What is the heading of the last top-level section below the page title?")).text).toMatch(/Selected: section 3 of 3, H2 "Deploy"\.\n\n## Deploy/);
    for (const [query, index] of [["What is the second of the three deployment steps?", 2], ["Which step is listed third?", 3]] as const) {
      expect((await relevant(url, query)).receipt).toMatchObject({ intent: "positional", position: index });
    }
    expect((await relevant(url, "Who finished first among the candidates?")).receipt.intent).toBeUndefined();
  });

  it("counts a split section once even when a table sits between its parts", async () => {
    const para = (k: number) => `<p>${Array.from({ length: 90 }, (_, i) => `Evolution detail sentence ${k}-${i}.`).join(" ")}</p>`;
    const url = `<main><h1>CRISPR</h1><p>Intro.</p><h2>History</h2><p>Discovered in bacteria.</p>
      <h2>Evolution</h2>${para(1)}${para(2)}${para(3)}<table><tr><th>Type</th><th>Gene</th></tr><tr><td>I</td><td>cas3</td></tr></table>${para(4)}${para(5)}${para(6)}
      <h2>Identification</h2><p>Arrays are found by search tools.</p><h2>Applications</h2><p>Genome editing.</p></main>`;
    const { text } = await relevant(url, "What is the third level-two section and what is it about?");
    expect(text).toMatch(/^Page outline \(top-level sections in order\): 1\. History; 2\. Evolution; 3\. Identification; 4\. Applications\nSelected: section 3 of 4, H2 "Identification"\./);
  });

  it("treats a lone title heading as the page title when the page has no H1", async () => {
    const url = `<title>Stream | Node.js v25 Documentation</title><main><h2>Stream<a href="#stream">#</a></h2><p>A stream is an abstract interface.</p>
      <h3>Organization of this document<a href="#org">#</a></h3><p>This document has two sections.</p>
      <h3>Types of streams<a href="#types">#</a></h3><p>There are four fundamental stream types.</p></main>`;
    const first = await relevant(url, "What is the first highest-level section below the page title?");
    expect(first.text).toMatch(/^Page outline \(top-level sections in order\): 1\. Organization of this document; 2\. Types of streams\nSelected: section 1 of 2, H3 "Organization of this document"\./);
    const explicit = await relevant(url, "What is the first H2 section?");
    expect(explicit.text).toMatch(/Selected: section 1 of 1, H2 "Stream"\./);
    // A long section split into parts keeps one outline entry even though only its first part carries the "#" link.
    const long = (k: string) => Array.from({ length: 6 }, (_, p) => `<p>${Array.from({ length: 90 }, (_, i) => `${k} detail ${p}-${i}.`).join(" ")}</p>`).join("");
    const split = `<title>Stream | Node.js v25 Documentation</title><main><h2>Stream<a href="#stream">#</a></h2><p>Intro.</p>
      <h3>Types of streams<a href="#types">#</a></h3>${long("Types")}<h3>API for stream consumers<a href="#api">#</a></h3><p>Consumers read.</p>
      <h3>Additional notes<a href="#notes">#</a></h3><p>Notes.</p></main>`;
    expect((await relevant(split, "What is the second highest-level section below the page title?")).text)
      .toMatch(/^Page outline \(top-level sections in order\): 1\. Types of streams; 2\. API for stream consumers; 3\. Additional notes\nSelected: section 2 of 3, H3 "API for stream consumers"\./);
    // "at the first level" after the noun is not a heading level for the target section.
    expect((await relevant(split, "What is the second section at the first level below the page title?")).receipt.headingLevel).toBeUndefined();
    // A title-like first H2 followed by sibling H2s is ambiguous: send the whole page instead of guessing.
    const siblings = `<title>Stream | Docs</title><main><h2>Stream</h2><p>Intro.</p><h3>Organization</h3><p>Two parts.</p>
      <h2>API for stream consumers</h2><p>Consumers read.</p><h3>Writable streams</h3><p>Write data.</p></main>`;
    expect((await relevant(siblings, "What is the second highest-level section below the page title?")).receipt)
      .toMatchObject({ strategy: "full", reason: "section-position-needs-full-page" });
  });

  it("counts the table of contents only when the question says to", async () => {
    const url = `<main><h1>Deterministic simulation testing</h1><p>Intro.</p><h2>Contents</h2><ul><li>Limitations</li><li>Example</li></ul>
      <h2>Limitations of conventional tests</h2><p>Flaky.</p><h2>Example Implementation</h2><p>Code.</p>
      <h2>Trade-offs</h2><p>Costs.</p><h2>Conclusion</h2><p>Done.</p></main>`;
    const counted = await relevant(url, "Counting the table of contents as the first H2 below the title, what is the fourth H2 heading?");
    expect(counted.text).toMatch(/^Page outline \(top-level sections in order\): 1\. Contents; 2\. Limitations of conventional tests; 3\. Example Implementation; 4\. Trade-offs; 5\. Conclusion\nSelected: section 4 of 5, H2 "Trade-offs"\./);
    expect(counted.receipt).toMatchObject({ intent: "positional", position: 4, headingLevel: 2 });
    expect((await relevant(url, "Excluding the table of contents, what is the fourth H2 heading?")).text).toMatch(/Selected: section 4 of 4, H2 "Conclusion"\./);
    // The question does not say whether the contents heading counts: send the page rather than guess.
    expect((await relevant(url, "What are the contents of the fourth H2 section?")).receipt)
      .toMatchObject({ strategy: "full", reason: "section-position-needs-full-page" });
    expect((await relevant(url, "Where is the table of contents, and what is the second H2 heading?")).receipt)
      .toMatchObject({ strategy: "full", reason: "section-position-needs-full-page" });
  });

  it("does not count a page feedback block as the last article section", async () => {
    const url = `<main><h1>Using the Fetch API</h1><p>Intro.</p><h2>Making a request</h2><p>Call fetch().</p>
      <h2>Handling the response</h2><p>Check ok.</p><h2>See also</h2><ul><li>Service workers</li></ul>
      <h2>Help improve MDN</h2><p>Was this page helpful to you?</p></main>`;
    expect((await relevant(url, "What is the last H2 section below the page title, and what does it explain?")).text)
      .toMatch(/Selected: section 3 of 3, H2 "See also"\./);
  });

  it("keeps headings whose id merely starts with a recommendation word", async () => {
    const url = `<main><h1>Build configuration overview</h1><p>Intro.</p><h2 id="build-settings">Build settings</h2><p>Set the command.</p>
      <h2 id="recommendations-for-specific-setups">Recommendations for specific setups</h2><p>Consider these suggestions.</p>
      <h2 id="build-image-selection">Build image selection</h2><p>Builds run in a virtual machine.</p>
      <div id="recommendations"><h3>Recommended for you</h3><p>Other article.</p></div></main>`;
    const { text } = await relevant(url, "What is the heading of the third H2 section below the page title?");
    expect(text).toMatch(/^Page outline \(top-level sections in order\): 1\. Build settings; 2\. Recommendations for specific setups; 3\. Build image selection\nSelected: section 3 of 3, H2 "Build image selection"\./);
    expect(text).not.toContain("Other article.");
  });

  it("counts only headings below the page title", async () => {
    const url = `<title>How United streams changes | AWS Architecture Blog</title><main><h2>AWS Architecture Blog</h2>
      <h1>How United streams changes</h1><p>Intro.</p><h2>Solution walkthrough</h2><p>Replicate changes in near real time.</p>
      <h2>Solution creation</h2><p>Steps.</p><h2>Conclusion</h2><p>Done.</p></main>`;
    expect((await relevant(url, "What is the first H2 heading below the article title, and what does that section demonstrate?")).text)
      .toMatch(/^Page outline \(top-level sections in order\): 1\. Solution walkthrough; 2\. Solution creation; 3\. Conclusion\nSelected: section 1 of 3, H2 "Solution walkthrough"\./);
  });

  it("sends the page when an unmentioned on-page table of contents makes the count ambiguous", async () => {
    const url = `<main><h1>How to find the Dropbox folder</h1><p>Intro.</p><h2>In this article</h2><ul><li>See location</li><li>Shortcut</li></ul>
      <h2>How to see your Dropbox folder location</h2><p>Open preferences.</p><h2>Create a shortcut</h2><p>Drag the folder.</p>
      <h2>Find paths programmatically</h2><p>Read info.json.</p></main>`;
    expect((await relevant(url, "What is the heading of the second H2 section below the article title?")).receipt)
      .toMatchObject({ strategy: "full", reason: "section-position-needs-full-page" });
    // A contents block after the article (a sidebar rendered last) does not change how earlier sections are counted.
    const trailing = `<main><h1>Introducing a model</h1><p>Intro.</p><h2>Why fine-tune</h2><p>Reasons.</p><h2>Early use cases</h2><p>Cases.</p>
      <h2>From a blank dashboard</h2><p>Drafts.</p><h2>Table of Contents</h2><ul><li>Why fine-tune</li><li>Early use cases</li></ul></main>`;
    expect((await relevant(trailing, "What is the heading of the third H2 section below the article title?")).text)
      .toMatch(/Selected: section 3 of 3, H2 "From a blank dashboard"\./);
    expect((await relevant(url, "Not counting the table of contents, what is the second H2 section?")).text)
      .toMatch(/Selected: section 2 of 3, H2 "Create a shortcut"\./);
  });

  it("states the selected section's heading level so nested headings are not mistaken for it", async () => {
    const url = `<main><h1>Explainers</h1><p>Intro.</p><h2>Inflation</h2><p>Prices rise.</p><h2>Interest rates</h2><p>Bank Rate.</p>
      <h2>The basics</h2><p>Money and banks.</p><h3>Do you have a question?</h3><p>Contact us.</p></main>`;
    const { text, receipt } = await relevant(url, "What is the last second-level section?");
    expect(text).toMatch(/^Page outline \(top-level sections in order\): 1\. Inflation; 2\. Interest rates; 3\. The basics\nSelected: section 3 of 3, H2 "The basics"\.\n\n## The basics[\s\S]*### Do you have a question\?/);
    expect(receipt).toMatchObject({ intent: "positional", position: "last", headingLevel: 2 });
  });

  it("counts numbered H1 sections when the page title is not an H1", async () => {
    const url = `<title>CREATE TABLE</title><main><h1>1. Syntax</h1><p>Grammar.</p><h1>2. The CREATE TABLE command</h1><p>Creates.</p>
      <h2>2.1. AS SELECT</h2><p>Copies.</p><h1>3. Column Definitions</h1><p>Columns.</p><h2>3.1. Data Types</h2><p>Types.</p>
      <h2>3.2. The DEFAULT clause</h2><p>Defaults.</p><h1>4. Constraint enforcement</h1><p>INSERT and UPDATE check constraints.</p>
      <h2>4.1. Response to violations</h2><p>Abort.</p><h1>5. ROWIDs</h1><p>Rowid.</p></main>`;
    expect((await relevant(url, "What is the heading of the fourth top-level section below the page title?")).text)
      .toMatch(/^Page outline \(top-level sections in order\): 1\. 1\. Syntax; 2\. 2\. The CREATE TABLE command; 3\. 3\. Column Definitions; 4\. 4\. Constraint enforcement; 5\. 5\. ROWIDs\nSelected: section 4 of 5, H1 "4\. Constraint enforcement"\.[\s\S]*INSERT and UPDATE check constraints\.[\s\S]*4\.1\. Response to violations/);
    // One H1 that is the article title still means counting starts at H2.
    const titled = `<title>Guide</title><main><h1>Guide</h1><p>Intro.</p><h2>Install</h2><p>a</p><h2>Configure</h2><p>b</p></main>`;
    expect((await relevant(titled, "What is the second top-level section below the page title?")).text)
      .toMatch(/Selected: section 2 of 2, H2 "Configure"\./);
  });

  it("does not count trailing cards that link to other posts as article sections", async () => {
    const url = `<title>How we built shared channels</title><main><h1>How we built shared channels</h1><p>Intro.</p>
      <h2>Before shared channels</h2><p>History.</p><h2>Architecture</h2><p>Design.</p><h2>What's next</h2><p>Sharing across many organizations.</p>
      <h2><a href="https://example.com/blog/other-post">Another post</a></h2><p>Teaser.</p>
      <h2><a href="https://example.com/blog/third-post">A third post</a></h2><p>Teaser.</p></main>`;
    expect((await relevant(url, "What is the last H2 in the article body below the title, excluding recommended posts?")).text)
      .toMatch(/^Page outline \(top-level sections in order\): 1\. Before shared channels; 2\. Architecture; 3\. What's next\nSelected: section 3 of 3, H2 "What's next"\./);
    // A single linked heading at the end may be a real section, so it is still counted.
    const single = url.replace(/<h2><a href="https:\/\/example\.com\/blog\/third-post">[\s\S]*?<\/p>/, "");
    expect((await relevant(single, "What is the last H2 in the article body below the title?")).text)
      .toMatch(/Selected: section 4 of 4, H2 "Another post"\./);
  });

  it("counts back from the end for third-from-last, second-to-last and penultimate sections", async () => {
    expect(positionalIntent("What is the heading of the third-from-last H2 section on the page?"))
      .toMatchObject({ index: 3, fromEnd: true, structure: "section", headingLevel: 2 });
    expect(positionalIntent("Which is the second to last step?")).toMatchObject({ index: 2, fromEnd: true, structure: "list" });
    expect(positionalIntent("What does the penultimate section cover?")).toMatchObject({ index: 2, fromEnd: true, structure: "section" });
    expect(positionalIntent("What is the third H2 section?")).not.toHaveProperty("fromEnd");
    const url = `<main><h1>High Blood Pressure</h1><p>Intro.</p><h2>Causes</h2><p>a</p><h2>Symptoms</h2><p>b</p><h2>Treatment</h2><p>c</p>
      <h2>Prognosis</h2><p>Treatment lowers the risk of stroke.</p><h2>More Information</h2><p>d</p><h2>Drug Information</h2><p>e</p></main>`;
    const { text, receipt } = await relevant(url, "What is the heading of the third-from-last H2 section on the page, and what is its main point?");
    expect(text).toMatch(/Selected: section 4 of 6, H2 "Prognosis"\.[\s\S]*Treatment lowers the risk of stroke\./);
    expect(receipt).toMatchObject({ intent: "positional", position: 3, fromEnd: true });
  });

  it("reads counting instructions and 'the last one' in section-position questions", () => {
    expect(positionalIntent("Counting the introductory statement heading as the first H2 section, what is the heading of the third H2 section?"))
      .toMatchObject({ index: 3, structure: "section" });
    expect(positionalIntent("Counting every H2 section in order from the first one below the page title, what is the heading of the fifth H2 section?"))
      .toMatchObject({ index: 5, structure: "section" });
    expect(positionalIntent("Looking only at the page's top-level sections, what is the heading of the last one?"))
      .toMatchObject({ index: "last", structure: "section" });
    expect(positionalIntent("Leaving out the references and related links, what is the last H2 section?"))
      .toMatchObject({ index: "last", skipReferences: true });
    expect(positionalIntent("What is the last H2 section?")).not.toHaveProperty("skipReferences");
  });

  it("counts article sections that merely start like recirculation widgets, and skips a contents heading alone", async () => {
    const prose = (word: string) => `<p>${`${word} explains how values are stored and converted between types. `.repeat(6)}</p>`;
    const url = `<main><h1>Tensors</h1><h2>Basics</h2>${prose("Basics")}<h2>More on DTypes</h2>${prose("DTypes")}
      <h2>Sparse tensors</h2>${prose("Sparse")}<h2>More on Collaboration</h2><ul><li><a href="/a">Post A</a></li><li><a href="/b">Post B</a></li></ul></main>`;
    const last = await relevant(url, "What is the heading of the last H2 section, and what is its main point?");
    expect(last.text).toContain('Selected: section 3 of 3, H2 "Sparse tensors".');
    const nlab = `<main><h1>group</h1><h2>Concepts</h2>${prose("Concepts")}<h1>Contents</h1><h2>Definition</h2>${prose("Definition")}
      <h2>Literature</h2>${prose("Literature")}</main>`;
    expect((await relevant(nlab, "What is the heading of the last H2 section?")).text).toContain('Selected: section 3 of 3, H2 "Literature".');
    const refs = `<main><h1>Sleep</h1><h2>Why</h2>${prose("Why")}<h2>Everyone?</h2>${prose("Everyone")}<h2>References</h2><ol><li>Smith 2020.</li></ol></main>`;
    expect((await relevant(refs, "Leaving out the references, what is the heading of the last H2 section?")).text)
      .toContain('Selected: section 2 of 2, H2 "Everyone?".');
  });

  it("sends the matching rows of a table too large for the budget, and fills its place with the next section", async () => {
    const rows = Array.from({ length: 400 }, (_, i) => `<tr><td>highway</td><td>value${i}</td><td>Road class number ${i} used for ordinary traffic on public roads.</td></tr>`).join("");
    const target = `<tr><td>cycleway</td><td>opposite</td><td>Deprecated value for one-way streets with two-way cycling. Replaced by oneway:bicycle=no.</td></tr>`;
    const url = `<main><h1>Key:highway</h1><h2>Values</h2><table><tr><th>Key</th><th>Value</th><th>Comment</th></tr>${rows}${target}${rows}</table>
      <h2>Usage</h2><p>Highway values describe roads.</p></main>`;
    const { text } = await relevant(url, "Which tag replaces the deprecated cycleway value for one-way streets?");
    expect(text).toContain("Replaced by oneway:bicycle=no.");
    expect(text).toMatch(/table rows that match the question/);
    expect(countTokens(text)).toBeLessThan(8000);
  });

  it("reads parenthesized levels and 'second-level' as heading levels, not positions", async () => {
    expect(positionalIntent("What is the heading of the last top-level (H2) section below the page title?"))
      .toMatchObject({ index: "last", structure: "section" });
    expect(positionalIntent("Counting the table of contents as the first second-level section under the page title, what is the heading of the fifth such section?"))
      .toMatchObject({ index: 5, structure: "section" });
    const prose = (word: string) => `<p>${`${word} explains how the server is set up and kept running. `.repeat(6)}</p>`;
    const url = `<main><h1>Install</h1><h2>Download</h2>${prose("Download")}<h2>Recommended server configuration</h2><p>Steps below.</p>
      <h3>Prepare environment</h3>${prose("Prepare")}<h2>Running</h2>${prose("Running")}</main>`;
    expect((await relevant(url, "What is the heading of the second H2 section?")).text)
      .toContain('Selected: section 2 of 3, H2 "Recommended server configuration".');
  });

  it("starts counting after a page title the question names", async () => {
    const url = `<title>Seat Belt Safety: Buckle Up America | Agency</title><main><h3>Vehicle Safety</h3><h1>Seat Belts</h1><h2>Overview</h2><p>Intro.</p>
      <h1>Consequences</h1><p>a</p><h1>Seat Belt Safety for Adults</h1><p>b</p><h1>Myth vs. The Real Deal</h1><p>Many myths surround seat belts.</p>
      <h1>Back Seat</h1><p>c</p></main>`;
    const named = await relevant(url, 'Counting only the H1 headings that come after the page title "Seat Belts", what is the third section?');
    expect(named.text).toMatch(/^Page outline \(top-level sections in order\): 1\. Consequences; 2\. Seat Belt Safety for Adults; 3\. Myth vs\. The Real Deal; 4\. Back Seat\nSelected: section 3 of 4, H1 "Myth vs\. The Real Deal"\./);
    // Without the named title the first H1 is still counted, as before.
    expect((await relevant(url, "What is the third H1 heading on the page?")).text).toMatch(/Selected: section 3 of 5, H1 "Seat Belt Safety for Adults"\./);
  });

  it("treats a fact sheet or explainer as the page in summary requests", () => {
    expect(summaryIntent("How does the fact sheet explain malaria as a whole: how it spreads and how to prevent it?")).toBe(true);
    expect(summaryIntent("What does this explainer say overall about data breaches?")).toBe(true);
    expect(summaryIntent("What does the fact sheet say about bed nets?")).toBe(false);
  });

  it("treats a request to explain the page as a whole as a summary, whatever the page is called", () => {
    expect(summaryIntent("How would you explain this TypeScript 5.0 announcement as a whole to a colleague?")).toBe(true);
    expect(summaryIntent("How would you explain CDA as a whole: what problem does it address and how is it treated?")).toBe(true);
    expect(summaryIntent("Which section describes the economy as a whole?")).toBe(false);
    expect(summaryIntent("How would you explain the term \"cell\"?")).toBe(false);
  });

  it("matches inflected question words at the start of page words", async () => {
    expect([stemOf("tests"), stemOf("configured"), stemOf("studies"), stemOf("running"), stemOf("port")])
      .toEqual(["test", "configur", "stud", undefined, undefined]);
    const url = `<main><h1>Guide</h1><h2>Alpha</h2><p>Use the default value here.</p>
      <h2>Beta</h2><p>Set test-port to the default value.</p></main>`;
    const { text } = await relevant(url, "Which default value applies in tests?", { maxSections: 1 });
    expect(text).toContain("test-port");
  });

  it("sends a long section's sibling parts with the part that matched when they are small", () => {
    const section = (id: string, heading: string, tokenCount: number) => ({ id, heading, tokenCount, level: 2, markdown: heading }) as unknown as XRayReport["sections"][number];
    const parts = [section("a", "Intro", 50), section("b", "Testing (1/3)", 300), section("c", "Testing (2/3)", 300),
      section("d", "Testing (3/3)", 20), section("e", "Testing — Table: ports", 100), section("f", "Huge (1/2)", 900), section("g", "Huge (2/2)", 900)];
    const report = { sections: parts } as unknown as XRayReport;
    expect(withWholeSections(report, [parts[1], parts[0]]).map(s => s.id)).toEqual(["b", "c", "d", "e", "a"]);
    expect(withWholeSections(report, [parts[5]]).map(s => s.id)).toEqual(["f"]);
  });

  it("sends the whole page for summaries when it fits, otherwise a condensed page covering every section", async () => {
    const url = "<title>Guide</title><main><h1>Guide</h1>" + Array.from({ length: 12 }, (_, i) =>
      `<h2>Topic ${i}</h2><p>Lead sentence number ${i} explains the topic clearly. ${"Supporting detail sentence. ".repeat(60)}</p><p>Second paragraph ${i}.</p>`).join("")
      + "<h2>References</h2><p>Citation list that should not appear in the digest at all.</p></main>";
    const whole = await relevant(url, "Summarize this page");
    expect(whole.receipt).toMatchObject({ intent: "summary", strategy: "full" });
    expect(whole.text).toContain("Second paragraph 11.");
    const { text, receipt } = await relevant(url, "요약해줘", { maxTokens: 900 });
    for (let i = 0; i < 12; i++) expect(text).toContain(`## Topic ${i}\n\nLead sentence number ${i} explains the topic clearly.`);
    expect(text).not.toContain("Citation list");
    expect(receipt).toMatchObject({ intent: "summary", strategy: "digest", deliveredTokens: countTokens(text) });
    expect(receipt.deliveredTokens).toBeLessThanOrEqual(900);
    expect(receipt.deliveredTokens).toBeGreaterThan(600);
  });

  it("re-ranks candidate pages by content coverage and returns no page bodies", async () => {
    const pages = {
      promise: "<title>Promise</title><main><h1>Promise</h1><p>A promise represents a future value of a request.</p></main>",
      abort: "<title>AbortController</title><main><h1>AbortController</h1><p>Abort a fetch request before it completes by calling abort() on the controller signal.</p></main>",
      broken: "not a url",
    };
    const result = await client.callTool({ name: "rank_pages", arguments: {
      query: "How do I cancel a fetch request?", urls: [pages.promise, pages.abort, pages.broken] } });
    const text = Array.isArray(result.content) ? String(result.content[0].text) : "";
    const ranked = JSON.parse(text);
    expect(ranked.pages.map((p: { title: string }) => p.title)).toEqual(["AbortController", "Promise"]);
    expect(ranked.pages[0].score).toBeGreaterThan(ranked.pages[1].score);
    expect(ranked.pages[1].missingTerms).toEqual(expect.arrayContaining(["cancel", "fetch"]));
    expect(ranked.failed).toEqual([{ url: "not a url", error: expect.stringMatching(/absolute http/) }]);
    expect(text).not.toContain("calling abort()");
    expect(result._meta?.responseTextTokens).toBe(countTokens(text));
    const read = await relevant(pages.abort, "How do I cancel a fetch request?", { snapshotHash: ranked.pages[0].snapshotHash });
    expect(read.text).toContain("calling abort()");
  });

  it("reads a second page only while part of a compound question is uncovered, and never more than three", async () => {
    const filler = (topic: string) => Array.from({ length: 30 }, (_, i) =>
      `<h2>${topic} note ${i}</h2><p>${topic} background paragraph ${i} about queues and consumers in general terms.</p>`).join("");
    const pages = {
      setup: "<title>Queues: get started</title><main><h1>Get started with Queues</h1>"
        + "<h2>Install the CLI</h2><p>Install the CLI, then create a queue:</p><pre><code>npm install queues-cli\nqueues create my-queue</code></pre>"
        + filler("Setup") + "</main>",
      limits: "<title>Queues limits</title><main><h1>Queues limits</h1>"
        + "<h2>Message limits</h2><p>A message can be at most 128 KB. Each queue accepts up to 5,000 messages per second.</p>"
        + filler("Limits") + "</main>",
      pricing: "<title>Queues pricing</title><main><h1>Queues pricing</h1>"
        + "<h2>Price</h2><p>Operations are billed at $0.40 per million.</p>" + filler("Pricing") + "</main>",
    };
    const urls = [pages.pricing, pages.limits, pages.setup];
    const read = async (args: Record<string, unknown>) => {
      const result = await client.callTool({ name: "read_pages", arguments: { urls, ...args } });
      const blocks = (result.content as { text: string }[]).map(b => b.text);
      if (result.isError) throw new Error(blocks[0]);
      return { pages: blocks.slice(0, -1), receipt: JSON.parse(blocks.at(-1)!) };
    };
    const query = "How do I install queues and what is the maximum message size limit?";

    // Default maxPages = 1: the top page only, with the missing aspect named.
    const one = await read({ query });
    expect(one.receipt).toMatchObject({ pagesRead: 1, maxPages: 1, stoppedReason: "max-pages",
      coverage: { partial: true } });
    expect(one.receipt.coverage.uncoveredAspects.length).toBe(1);

    const three = await read({ query, maxPages: 3 });
    expect(three.receipt).toMatchObject({ pagesRead: 2, stoppedReason: "all-aspects-covered",
      coverage: { coveredAspects: ["setup", "limits"], uncoveredAspects: [], partial: false } });
    const text = three.pages.join("\n");
    expect(text).toContain("npm install queues-cli");
    expect(text).toContain("at most 128 KB");
    expect(text).not.toContain("$0.40");
    expect(three.receipt.totalTokens).toBe(three.pages.reduce((n, page) => n + countTokens(page), 0));
    expect(three.receipt.totalTokens).toBeLessThan(three.receipt.candidateMarkdownTokens);
    expect(three.receipt.pages).toHaveLength(2);
    expect(three.receipt.summary).toMatch(/^Token X-Ray: /);

    // The cap holds whatever the caller asks for, and a question naming no aspect reads one page.
    await expect(read({ query, maxPages: 4 })).rejects.toThrow();
    const plain = await read({ query: "queues consumers", maxPages: 3 });
    expect(plain.receipt).toMatchObject({ pagesRead: 1, stoppedReason: "no-aspects-in-question" });
    expect(plain.receipt.coverage).toBeUndefined();

    // rank_pages names the aspects a candidate page lacks altogether.
    const ranked = await client.callTool({ name: "rank_pages", arguments: { urls, query } });
    const list = JSON.parse((ranked.content as { text: string }[])[0].text).pages as { title: string; uncoveredAspects?: string[] }[];
    expect(list.find(p => p.title === "Queues pricing")?.uncoveredAspects).toEqual(["setup", "limits"]);
  });

  it("never sends an empty read when no section matches the question, for example a Korean question", async () => {
    type Result = { content: { text: string }[] };
    const sections = Array.from({ length: 12 }, (_, i) => `<h2>Topic ${i}</h2><p>${"Plain words about the topic. ".repeat(40)}</p>`).join("");
    const url = `<title>Objects</title><main><h1>Objects</h1>${sections}<h2>Limits</h2><p>An object can be up to 5 TiB.</p></main>`;
    for (const query of ["zzz qqq", "객체의 최대 크기는 얼마인가요?"]) {
      const result = await client.callTool({ name: "read_adaptive", arguments: { url, query, minSavedTokens: 0 } }) as Result;
      const receipt = JSON.parse(result.content.at(-1)!.text);
      expect(result.content[0].text).toContain("5 TiB");
      expect(receipt.reason).toBe("no-section-matches-query");
    }
    const korean = await client.callTool({ name: "read_adaptive", arguments: { url, query: "객체의 최대 크기는 얼마인가요?" } }) as Result;
    expect(JSON.parse(korean.content.at(-1)!.text).coverage).toEqual({ coveredAspects: ["limits"], uncoveredAspects: [], partial: false });
    const capped = await client.callTool({ name: "read_adaptive", arguments: { url, query: "zzz qqq", maxTokens: 300 } }) as Result;
    expect(JSON.parse(capped.content.at(-1)!.text)).toMatchObject({ strategy: "condensed", reason: "no-section-matches-query" });
    expect(capped.content[0].text.trim()).not.toBe("");
  });

  it("adds coverage to a read only when the question names an aspect, and says what is missing", async () => {
    const url = "<title>Webhooks</title><main><h1>Webhooks</h1><h2>Create a webhook</h2>"
      + "<ol><li>Open the dashboard and create a webhook.</li><li>Enter the endpoint URL.</li></ol>"
      + "<h2>Limits</h2><p>Each account can have up to 16 endpoints.</p></main>";
    const asked = await relevant(url, "How do I set up a webhook and what is the rate limit?");
    // The page states a limit, but on endpoints, not on the rate the question asks about.
    expect(asked.receipt.coverage).toEqual({ coveredAspects: ["setup"], uncoveredAspects: ["limits"], partial: true });
    const rate = await relevant(url.replace("Each account can have up to 16 endpoints.", "Each webhook accepts up to 100 requests per second."),
      "How do I set up a webhook and what is the rate limit?");
    expect(rate.receipt.coverage).toEqual({ coveredAspects: ["setup", "limits"], uncoveredAspects: [], partial: false });
    const plain = await relevant(url, "Where is the endpoint URL entered?");
    expect(plain.receipt.coverage).toBeUndefined();
  });
});

