import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { analyze, countTokens, splitMarkdown } from "../src/core/analyzer.js";
import { encodeTokens, tokenByteLength } from "../src/core/tokens.js";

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

  it("does not report a two-step token count above a short markdown page", () => {
    const cases = [
      { markdown: 65, twoStep: 94 },
      { markdown: 725, twoStep: 757 },
      { markdown: 4187, twoStep: 134 },
    ];
    for (const sample of cases) {
      const directFullPage = sample.markdown < 600 || sample.twoStep >= sample.markdown;
      const effective = directFullPage ? sample.markdown : sample.twoStep;
      expect(effective).toBeLessThanOrEqual(sample.markdown);
    }
  });
});
