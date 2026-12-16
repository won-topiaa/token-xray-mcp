import { describe, expect, it } from "vitest";
import { parseCopilotEvents, parseJsonReply } from "../scripts/answer-model.js";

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
});
