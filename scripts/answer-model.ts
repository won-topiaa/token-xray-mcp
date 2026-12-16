import { execFile } from "node:child_process";
import { JSDOM } from "jsdom";
import { normalizeVisible } from "./evidence-block.js";

export function sourceText(html: string) {
  const dom = new JSDOM(html);
  try {
    const doc = dom.window.document;
    const main = doc.querySelector("main, [role=main], article") ?? doc.body;
    main.querySelectorAll("script,style,svg,nav,footer,header").forEach(node => node.remove());
    main.querySelectorAll("td, th").forEach(cell => cell.append(" | "));
    return (main.textContent ?? "").replace(/[^\S\n]+/g, " ").replace(/\n\s*\n+/g, "\n").trim();
  } finally { dom.window.close(); }
}

export const containsQuote = (source: string, quote: string) =>
  normalizeVisible(source).includes(normalizeVisible(quote));

export async function modelCall(model: string, prompt: string, schema?: object) {
  const jsonSchema = schema ? { ...schema, $schema: undefined } : undefined;
  const args = ["--print", "--output-format", "json", "--model", model, "--effort", "medium", "--tools", "",
    "--no-session-persistence", "--restricted", "--strict-mcp-config",
    ...(jsonSchema ? ["--json-schema", JSON.stringify(jsonSchema)] : [])];
  const output = await new Promise<string>((resolve, reject) => {
    const child = execFile("claude", args, { cwd: "/tmp", timeout: 180_000, maxBuffer: 8 * 1024 * 1024 },
      (error, stdout, stderr) => {
        if (error) {
          const output = `${stderr}\n${stdout}`;
          if (output.includes("usage_limit_reached") || output.includes("You've hit your 5-hour limit")) {
            reject(new Error(`${model} CLI usage limit reached`));
          } else {
            reject(new Error(`${model} CLI failed (${error.code ?? error.signal}): ${stderr.slice(-500) || stdout.slice(-500)}`));
          }
        }
        else resolve(stdout);
      });
    child.stdin?.on("error", reject);
    child.stdin?.end(prompt);
  });
  const response = JSON.parse(output) as {
    is_error: boolean; modelUsage?: Record<string, unknown>; result?: string; structured_output?: unknown;
  };
  const models = Object.keys(response.modelUsage ?? {});
  if (response.is_error || models.length !== 1) throw new Error(`${model}: invalid model response`);
  const result = schema ? response.structured_output : response.result?.trim();
  if (!result) throw new Error(`${model}: no answer returned`);
  return { model: models[0], result };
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
