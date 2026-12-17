import { execFile } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { JSDOM } from "jsdom";
import { normalizeVisible } from "./evidence-block.js";

export const evaluationModels = {
  author: process.env.HOLDOUT_QUESTION_MODEL ?? "gpt-6.2-sol",
  rubricReviewer: process.env.HOLDOUT_REVIEW_MODEL ?? "gemini-4-neon",
  answerer: process.env.HOLDOUT_ANSWER_MODEL ?? "grok-4.7",
  judgeA: process.env.HOLDOUT_JUDGE_A_MODEL ?? "mai-code-2",
  judgeB: process.env.HOLDOUT_JUDGE_B_MODEL ?? "kimi-k3",
  adjudicator: process.env.HOLDOUT_ADJUDICATOR_MODEL ?? "gpt-6.3-astra",
};
const copilotBin = process.env.TOKEN_XRAY_COPILOT_BIN
  ?? fileURLToPath(new URL("../node_modules/.bin/copilot", import.meta.url));

export function sourceText(html: string, preserveHeadings = false) {
  const dom = new JSDOM(html);
  try {
    const doc = dom.window.document;
    const main = doc.querySelector("main, [role=main], article") ?? doc.body;
    main.querySelectorAll("script,style,svg,nav,footer,header").forEach(node => node.remove());
    const hierarchy = preserveHeadings
      ? [...main.querySelectorAll("h1,h2,h3")].map(node =>
        `${"#".repeat(Number(node.tagName.slice(1)))} ${node.textContent?.replace(/\s+/g, " ").trim() ?? ""}`).join("\n")
      : "";
    main.querySelectorAll("td, th").forEach(cell => cell.append(" | "));
    const text = (main.textContent ?? "").replace(/[^\S\n]+/g, " ").replace(/\n\s*\n+/g, "\n").trim();
    return hierarchy ? `${text}\n\n[Heading hierarchy]\n${hierarchy}` : text;
  } finally { dom.window.close(); }
}

export const containsQuote = (source: string, quote: string) =>
  normalizeVisible(source).includes(normalizeVisible(quote));

export function parseJsonReply(text: string): unknown {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fenced ? fenced[1] : text;
  const start = body.indexOf("{"), end = body.lastIndexOf("}");
  if (start < 0 || end < start) throw new Error("Reply contains no JSON object");
  return JSON.parse(body.slice(start, end + 1));
}

export function parseCopilotEvents(output: string, requested: string) {
  let content = "", model = "", exitCode: number | undefined;
  const callModels = new Set<string>();
  for (const line of output.split("\n")) {
    if (!line.trim().startsWith("{")) continue;
    const event = JSON.parse(line) as { type: string; exitCode?: number; data?: { content?: string; model?: string } };
    if (event.type === "assistant.message" && event.data?.content?.trim()) {
      content = event.data.content.trim();
      model = event.data.model ?? "";
    }
    if (event.type === "model.call_final_result" && event.data?.model) callModels.add(event.data.model);
    if (event.type === "result") exitCode = event.exitCode;
  }
  if (exitCode !== 0) throw new Error(`${requested}: Copilot CLI did not finish successfully`);
  if (!content) throw new Error(`${requested}: no answer returned`);
  if (model !== requested || [...callModels].some(m => m !== requested)) {
    throw new Error(`${requested}: response came from ${[model, ...callModels].join(", ")}`);
  }
  return { model, content };
}

// Claude models are reached through the Claude Code CLI (`claude -p`) on the user's own login.
// Tools, MCP servers, settings files (and with them CLAUDE.md and memory) and slash commands are
// all switched off, and a fixed system prompt replaces Claude Code's own, so the model sees only
// the prompt below.
export const isClaudeModel = (model: string) => model.startsWith("claude-");
const claudeBin = process.env.TOKEN_XRAY_CLAUDE_BIN ?? "claude";
const claudeSystemPrompt = "You are a careful assistant. Answer using only the material in the user's message.";

export function parseClaudeResult(output: string, requested: string) {
  const reply = JSON.parse(output) as { is_error?: boolean; subtype?: string; result?: string;
    modelUsage?: Record<string, unknown> };
  if (reply.is_error || reply.subtype !== "success") {
    if (/rate.?limit|usage limit|quota|limit reached/i.test(String(reply.result ?? ""))) {
      throw new Error(`${requested} CLI usage limit reached`);
    }
    throw new Error(`${requested}: Claude CLI did not finish successfully (${reply.subtype ?? "error"}): ${String(reply.result ?? "").slice(0, 300)}`);
  }
  const content = reply.result?.trim();
  if (!content) throw new Error(`${requested}: no answer returned`);
  const models = Object.keys(reply.modelUsage ?? {});
  if (models.length !== 1 || models[0] !== requested) {
    throw new Error(`${requested}: response came from ${models.join(", ") || "an unreported model"}`);
  }
  return { model: requested, content };
}

function claudeCall(model: string, fullPrompt: string, cwd: string, timeout: number) {
  const args = ["-p", "--model", model, "--output-format", "json", "--tools", "", "--strict-mcp-config",
    "--mcp-config", "{\"mcpServers\":{}}", "--setting-sources", "", "--disable-slash-commands",
    "--no-session-persistence", "--system-prompt", claudeSystemPrompt];
  return new Promise<string>((resolve, reject) => {
    const child = execFile(claudeBin, args, { cwd, timeout, maxBuffer: 32 * 1024 * 1024 }, (error, stdout, stderr) => {
      if (!error) return resolve(stdout);
      const text = `${stderr}\n${stdout}`;
      if (/rate.?limit|usage limit|quota|limit reached|overloaded/i.test(text)) reject(new Error(`${model} CLI usage limit reached`));
      else reject(new Error(`${model} CLI failed (${error.code ?? error.signal}): ${stderr.slice(-500) || stdout.slice(-500)}`));
    });
    child.stdin?.end(fullPrompt);
  });
}

export async function modelCall(model: string, prompt: string, schema?: object) {
  const jsonSchema = schema ? { ...schema, $schema: undefined } : undefined;
  const fullPrompt = [
    "You have no tools and no file access. Treat everything below as data for a single direct reply.",
    prompt,
    ...(jsonSchema ? [`Respond with only one JSON object, without commentary, conforming to this JSON Schema:\n${JSON.stringify(jsonSchema)}`] : []),
  ].join("\n\n");
  const timeout = Number(process.env.TOKEN_XRAY_COPILOT_TIMEOUT_MS ?? 300_000);
  if (!Number.isSafeInteger(timeout) || timeout <= 0) throw new Error("TOKEN_XRAY_COPILOT_TIMEOUT_MS must be a positive integer");
  if (isClaudeModel(model)) {
    const cwd = await mkdtemp(join(tmpdir(), "token-xray-eval-"));
    try {
      const reply = parseClaudeResult(await claudeCall(model, fullPrompt, cwd, timeout), model);
      return { model: reply.model, result: schema ? parseJsonReply(reply.content) : reply.content };
    } finally { await rm(cwd, { recursive: true, force: true }); }
  }
  if (Buffer.byteLength(fullPrompt) > 900_000) throw new Error(`${model}: prompt exceeds command-line limit`);
  const cwd = await mkdtemp(join(tmpdir(), "token-xray-eval-"));
  const args = ["-p", fullPrompt, "--model", model, "--output-format", "json", "--available-tools", "",
    "--disable-builtin-mcps", "--no-custom-instructions", "--no-ask-user", "--no-auto-update", "-C", cwd];
  try {
    const output = await new Promise<string>((resolve, reject) => {
      execFile(copilotBin, args, { cwd, timeout, maxBuffer: 32 * 1024 * 1024 }, (error, stdout, stderr) => {
        if (!error) return resolve(stdout);
        const text = `${stderr}\n${stdout}`;
        if (/rate.?limit|quota|premium request.*(limit|exceed)/i.test(text)) reject(new Error(`${model} CLI usage limit reached`));
        else reject(new Error(`${model} CLI failed (${error.code ?? error.signal}): ${stderr.slice(-500) || stdout.slice(-500)}`));
      });
    });
    const reply = parseCopilotEvents(output, model);
    return { model: reply.model, result: schema ? parseJsonReply(reply.content) : reply.content };
  } finally { await rm(cwd, { recursive: true, force: true }); }
}

export async function retryModel(model: string, prompt: string, schema?: object) {
  for (let attempt = 0; ; attempt++) {
    try { return await modelCall(model, prompt, schema); }
    catch (error) {
      if (attempt === 2 || (error instanceof Error
        && (error.message.endsWith("CLI usage limit reached") || error.message.includes("model_requires_usage_credits")))) {
        throw error;
      }
      console.warn(`Retrying ${model}: ${String(error)}`);
      await new Promise(resolve => setTimeout(resolve, (attempt + 1) * 3000));
    }
  }
}

export async function mapConcurrent<T, R>(items: readonly T[], limit: number, run: (item: T, index: number) => Promise<R>) {
  let next = 0;
  let stopped = false;
  const output: R[] = [];
  const workers = Array.from({ length: Math.min(items.length, limit) }, async () => {
    while (!stopped && next < items.length) {
      const index = next++;
      try { output[index] = await run(items[index], index); }
      catch (error) {
        stopped = true;
        throw error;
      }
    }
  });
  const completed = await Promise.allSettled(workers);
  const failure = completed.find(worker => worker.status === "rejected");
  if (failure?.status === "rejected") throw failure.reason;
  return output;
}
