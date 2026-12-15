import { describe, expect, it } from "vitest";
import { normalizeVisible, renderedVisible, sha256, sourceAnswerBlock } from "../scripts/evidence-block.js";

describe("source evidence blocks", () => {
  it("requires the cue and every answer condition in one block", () => {
    const html = `<main><p>Function timeout is 30 minutes.</p>
      <p>Exception: managed invocations permit 90 minutes except MQ.</p></main>`;
    expect(sourceAnswerBlock(html, "Function timeout", [["30 minutes"], ["except MQ"]]).hash).toBeNull();
  });

  it("selects the shortest eligible block and compares its rendered text", () => {
    const html = `<dl><dd><p>Timeout: <code>30 minutes</code>; except managed calls.</p>
      <p>Other restrictions apply.</p></dd></dl>`;
    const block = sourceAnswerBlock(html, "30 minutes", [["timeout"], ["except managed"]]);
    expect(block.hash).toBe(sha256("Timeout: 30 minutes; except managed calls."));
    expect(block.candidateCount).toBe(2);
    expect(renderedVisible("Timeout: `30 minutes`; except managed calls."))
      .toContain(normalizeVisible("Timeout: 30 minutes; except managed calls."));
  });
});
