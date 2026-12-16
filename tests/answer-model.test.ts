import { describe, expect, it } from "vitest";
import { parseCopilotEvents, parseJsonReply, sourceText } from "../scripts/answer-model.js";

const events = (model: string, content: string, exitCode = 0) => [
  { type: "model.call_final_result", data: { model, result: "success" } },
  { type: "assistant.message", data: { model, content: "" } },
  { type: "assistant.message", data: { model, content } },
  { type: "result", exitCode },
].map(event => JSON.stringify(event)).join("\n");

describe("Copilot CLI replies", () => {
  it("returns the final message and the model that actually answered", () => {
    expect(parseCopilotEvents(events("gpt-6.2-sol", " answer "), "gpt-6.2-sol"))
      .toEqual({ model: "gpt-6.2-sol", content: "answer" });
  });

  it("rejects replies from a different model or a failed session", () => {
    expect(() => parseCopilotEvents(events("auto-picked", "answer"), "gpt-6.2-sol")).toThrow(/response came from/);
    expect(() => parseCopilotEvents(events("gpt-6.2-sol", "answer", 1), "gpt-6.2-sol")).toThrow(/did not finish/);
  });

  it("extracts a JSON object from fenced or surrounding prose", () => {
    expect(parseJsonReply("Here:\n```json\n{\"ok\": true}\n```")).toEqual({ ok: true });
    expect(parseJsonReply("Result {\"a\": {\"b\": 1}} done")).toEqual({ a: { b: 1 } });
    expect(() => parseJsonReply("no json")).toThrow(/no JSON/);
  });

  it("preserves heading levels for positional-question holdouts without changing quoteable source text", () => {
    const html = `<main><h1>Guide</h1><h2>Install</h2><p>Run the installer.</p>
      <h3>Advanced setup</h3><p>Set the cache option.</p></main>`;
    const plain = sourceText(html);
    const structured = sourceText(html, true);
    expect(plain).not.toContain("[Heading hierarchy]");
    expect(structured).toContain("[Heading hierarchy]\n# Guide\n## Install\n### Advanced setup");
    expect(structured).toContain("Run the installer.");
    expect(structured).toContain("Advanced setup");
  });
});
