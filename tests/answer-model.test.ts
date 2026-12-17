import { describe, expect, it } from "vitest";
import { isClaudeModel, parseClaudeResult, parseCopilotEvents, parseJsonReply, sourceText } from "../scripts/answer-model.js";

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

  it("routes claude-* models to the Claude CLI and checks which model answered", () => {
    expect(isClaudeModel("claude-sonnet-5-5")).toBe(true);
    expect(isClaudeModel("grok-4.7")).toBe(false);
    const ok = (model: string, result = " answer ") => JSON.stringify({ type: "result", subtype: "success", is_error: false,
      result, modelUsage: { [model]: { inputTokens: 1 } } });
    expect(parseClaudeResult(ok("claude-sonnet-5-5"), "claude-sonnet-5-5")).toEqual({ model: "claude-sonnet-5-5", content: "answer" });
    expect(() => parseClaudeResult(ok("claude-haiku-5-5"), "claude-sonnet-5-5")).toThrow(/response came from/);
    expect(() => parseClaudeResult(ok("claude-sonnet-5-5", "  "), "claude-sonnet-5-5")).toThrow(/no answer/);
    const failed = (result: string) => JSON.stringify({ type: "result", subtype: "error_during_execution", is_error: true, result });
    expect(() => parseClaudeResult(failed("boom"), "claude-sonnet-5-5")).toThrow(/did not finish/);
    expect(() => parseClaudeResult(failed("Claude usage limit reached"), "claude-sonnet-5-5")).toThrow(/CLI usage limit reached$/);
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
