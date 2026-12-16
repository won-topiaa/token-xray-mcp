import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { analyze, analyzeFetched, countTokens, splitMarkdown } from "../src/core/analyzer.js";
import { encodeTokens, tokenByteLength } from "../src/core/tokens.js";
import { JSDOM } from "jsdom";
import { getEncoding } from "js-tiktoken";
import { marked } from "marked";

const fixture = readFileSync(new URL("./fixtures/sample.html", import.meta.url), "utf8");

describe("token analyzer", () => {
  it("counts with o200k_base", () => {
    expect(countTokens("Hello world")).toBeGreaterThan(0);
  });

  it("splits headings and tables into sections", () => {
    const markdown = "# Intro\n\nHello.\n\n## Pricing\n\n| Plan | Price |\n|---|---:|\n| Pro | $20 |\n\n### Details\n\nFine.";
    const sections = splitMarkdown(markdown);
    expect(sections.map(section => section.heading)).toContain("Pricing");
    expect(sections.some(section => section.markdown.includes("| Plan | Price |"))).toBe(true);
  });

  it("partitions raw tokens exhaustively", async () => {
    const report = await analyze(fixture);
    expect(report.buckets.reduce((sum, bucket) => sum + bucket.tokens, 0)).toBe(report.rawTokens);
    for (const name of ["scripts_styles", "chrome_nav", "ads_recommendations"]) {
      expect(report.buckets.find(bucket => bucket.bucket === name)?.tokens).toBeGreaterThan(0);
    }
  });

  it("encodes huge whitespace runs quickly with the same token IDs as js-tiktoken", () => {
    const html = `<div>alpha</div>${"\n        ".repeat(12_000)}<p>beta gamma</p>`;
    const started = Date.now();
    const tokens = encodeTokens(html);
    expect(Date.now() - started).toBeLessThan(3_000);
    expect(tokens.reduce((sum, token) => sum + tokenByteLength(token), 0)).toBe(Buffer.byteLength(html));
    const reference = getEncoding("o200k_base");
    for (const sample of [`x${" ".repeat(1_500)}y`, `<p>${"\n  \t".repeat(400)}</p> word`, `${"한".repeat(700)} ok`]) {
      expect(encodeTokens(sample)).toEqual(reference.encode(sample, [], []));
    }
  });

  it("maps encoded tokens to the exact original UTF-8 byte length", () => {
    for (const input of ["Hello world", "한글 영어 café 🇰🇷", '<script>console.log("안녕")</script>']) {
      const actual = encodeTokens(input).reduce((total, token) => total + tokenByteLength(token), 0);
      expect(actual).toBe(Buffer.byteLength(input, "utf8"));
    }
  });

  it("does not split headings inside fenced code", () => {
    const markdown = "# Example\n\n```markdown\n## not a heading\n```\n\n## Real heading\n\nText";
    const sections = splitMarkdown(markdown);
    expect(sections.map(section => section.heading)).toEqual(["Example", "Real heading"]);
    expect(sections[0].markdown).toContain("## not a heading");
  });

  it("extracts main content and returns outline sections", async () => {
    const report = await analyze(fixture);
    expect(report.title).toBe("Test Document");
    expect(report.markdownTokens).toBeGreaterThan(0);
    expect(report.sections.length).toBeGreaterThan(0);
  });

  it("preserves introductory prose, caveats, table headers, units and exceptions", async () => {
    const report = await analyze(`<main><h1>Limits</h1><p>Only on paid plans.</p>
      <aside><strong>Warning:</strong> Beta data is unaudited.</aside><h2>Quotas</h2>
      <table><tr><th>Plan</th><th>Timeout</th></tr>
      <tr><td><p>Standard</p></td><td><p>30 minutes</p><p>Except during migration.</p></td></tr></table>
      <table><caption>Legacy</caption><tr><td rowspan="2">Trial</td><td>5 seconds</td></tr><tr><td>Read only</td></tr></table>
      <p>These are per invocation.</p></main>`);
    expect(report.sections[0].markdown).toContain("Only on paid plans.");
    expect(report.sections[0].markdown).toContain("Beta data is unaudited.");
    const tables = report.sections.filter(s => s.heading.includes("Table"));
    expect(tables).toHaveLength(2);
    expect(tables[0].markdown).toMatch(/Plan \| Timeout[\s\S]+Standard \| 30 minutes<br>Except during migration/);
    expect(tables[1].markdown).toContain('rowspan="2"');
    expect(tables[1].markdown).toContain("Read only");
    expect(report.sections.at(-1)?.markdown).toBe("These are per invocation.");
  });

  it("keeps notes outside the main landmark and exact code inside a highlighted pre", async () => {
    const report = await analyze(`<aside role="note">Preview release only.</aside><main><h1>Demo</h1>
      <pre><span>x = 1</span>\nif x:\n    print("### title")\n# \`\`\`\n</pre></main>`);
    expect(report.sections[0].markdown).toContain("Preview release only.");
    expect(report.sections[1].markdown).toContain('````\nx = 1\nif x:\n    print("### title")\n# ```\n````');
  });

  it("preserves literal angle brackets and nested emphasis in inline code and headings", async () => {
    const report = await analyze(`<main><h2>When is <em>identity</em> safe?</h2>
      <p>Use “import &lt;module&gt;” with <code>python<em>NN</em>.dll</code> and <code>a\`b</code>.</p></main>`);
    expect(report.sections[0].heading).toBe("When is identity safe?");
    const output = JSDOM.fragment(marked.parse(report.sections[0].markdown, { async: false })).textContent;
    expect(output).toContain("Use “import <module>” with pythonNN.dll and a`b.");
  });

  it("omits image URLs, picture variants and image-only links while keeping captions and changing only derived counts", () => {
    const fetched = { url: "raw-html", partial: false, html: `<main><h1>Photo guide</h1>
      <p>Follow the <a href="/reference">written guide</a>, then inspect the example.</p>
      <figure><a href="/full-image.jpg"><picture><source srcset="/large.jpg 2x">
        <img src="/small.jpg" alt="Ports A and B have distinct labels"></picture></a>
        <figcaption>Figure 1. Connector labels.</figcaption></figure>
      <figure><img src="/redundant.jpg" alt="Figure 2. Mounting bracket."><figcaption>Figure 2. Mounting bracket.</figcaption></figure>
      <a href="/decorative-expanded"><img src="data:image/png;base64,abc123" alt=""></a>
      <aside role="note">Do not remove the cap.</aside></main>` };
    const baseline = analyzeFetched(fetched, { includeImageLinks: true });
    const report = analyzeFetched(fetched);
    expect(report.rawTokens).toBe(baseline.rawTokens);
    expect(report.buckets).toEqual(baseline.buckets);
    expect(report.snapshotHash).not.toBe(baseline.snapshotHash);
    expect(report.markdownTokens).toBeLessThan(baseline.markdownTokens);
    expect(report.markdown).toContain("[written guide](/reference)");
    expect(report.markdown).toContain("Ports A and B have distinct labels");
    expect(report.markdown).toContain("Figure 1. Connector labels.");
    expect(report.markdown.match(/Figure 2\. Mounting bracket\./g)).toHaveLength(1);
    expect(report.markdown).toContain("Do not remove the cap.");
    expect(report.markdown).not.toMatch(/!\[|\.jpg|data:image|decorative-expanded|srcset/);
  });

  it("removes image embeds from complex HTML tables without removing values or changing code examples", async () => {
    const report = await analyze(`<main><h1>Limits</h1>
      <table><caption>Quota by plan</caption><tr>
        <td><img alt="Premium" src="/badge.svg"></td><td>12 requests per second</td></tr></table>
      <pre><code>&lt;img src="/example.png"&gt;</code></pre></main>`);
    const table = report.sections.find(section => section.markdown.startsWith("<table"));
    expect(table?.markdown).toContain("Quota by plan");
    expect(table?.markdown).toContain("Premium");
    expect(table?.markdown).toContain("12 requests per second");
    expect(table?.markdown).not.toMatch(/<img|badge\.svg/);
    expect(report.markdown).toContain('<img src="/example.png">');
  });
});
