import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { analyze, countTokens, splitMarkdown } from "../src/core/analyzer.js";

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
  });

  it("extracts main content and returns outline sections", async () => {
    const report = await analyze(fixture);
    expect(report.title).toBe("Test Document");
    expect(report.markdownTokens).toBeGreaterThan(0);
    expect(report.sections.length).toBeGreaterThan(0);
  });
});
