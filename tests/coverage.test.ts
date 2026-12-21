import { describe, expect, it } from "vitest";
import { coverageFor } from "../src/core/coverage.js";

describe("coverage", () => {
  const englishPage = "# R2 limits\n\n| Feature | Limit |\n|---|---|\n| Object size | 5 TiB per object |\n\n# Pricing\n\nStorage costs $0.015 per GB-month.\n";
  const koreanPage = "# R2 안내\n## 요금\n저장 요금은 GB당 월 0.015달러입니다.\n## 제한\n객체 하나의 최대 크기는 5TiB입니다.";
  const korean = "R2의 최대 객체 크기와 저장 요금은 얼마인가요?";

  it("reads a Korean question against English and Korean pages", () => {
    expect(coverageFor(korean, englishPage)).toEqual({ coveredAspects: ["limits", "pricing"], uncoveredAspects: [], partial: false });
    expect(coverageFor(korean, koreanPage)).toEqual({ coveredAspects: ["limits", "pricing"], uncoveredAspects: [], partial: false });
    expect(coverageFor(korean, "# R2 안내\n## 제한\n객체 하나의 최대 크기는 5TiB입니다."))
      .toEqual({ coveredAspects: ["limits"], uncoveredAspects: ["pricing"], partial: true });
  });

  it("stays fast on page lines of tens of thousands of digits, brackets or tags", () => {
    const started = performance.now();
    for (const line of ["requests " + "1".repeat(80_000), "storage " + "1,".repeat(40_000), "requests " + "](".repeat(40_000),
      "requests " + "<".repeat(80_000), "requests".repeat(10_000) + " 5"]) {
      coverageFor("What is the rate limit for requests, and how much does storage cost?", line);
    }
    expect(performance.now() - started).toBeLessThan(1_000);
  });
});
