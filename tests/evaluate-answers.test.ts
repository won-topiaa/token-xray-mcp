import { describe, expect, it } from "vitest";
import { scorePairs } from "../scripts/evaluate-answers.js";

describe("paired answer evaluation gate", () => {
  const rows = Array.from({ length: 100 }, (_, i) => ({
    family: `family-${Math.floor(i / 20)}`,
    full: "correct" as const,
    "top-5": "correct" as "correct" | "partial" | "abstained",
  }));

  it("does not accept an undersized pilot even with perfect results", () => {
    expect(scorePairs(rows.slice(0, 30), 0.4)).toMatchObject({
      meetsObservedThresholds: true, hasCoverage: false, passes: false,
    });
  });

  it("counts partial answers and abstentions as failures and catches a weak domain", () => {
    const degraded = rows.map((row, i) => ({ ...row,
      "top-5": i === 0 ? "abstained" as const : i < 3 ? "partial" as const : row["top-5"],
    }));
    expect(scorePairs(degraded, 0.4)).toMatchObject({
      overall: { top5Correct: 97, regressions: 3 },
      byFamily: { "family-0": { top5Accuracy: 0.85 } },
      hasCoverage: true, passes: false,
    });
  });

  it("requires the measured savings floor as well as sufficient accuracy", () => {
    expect(scorePairs(rows, 0.29).passes).toBe(false);
    expect(scorePairs(rows, 0.3).passes).toBe(true);
  });
});
