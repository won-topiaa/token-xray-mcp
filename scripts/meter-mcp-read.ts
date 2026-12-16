import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { z } from "zod";
import { countTokens, type XRayReport } from "../src/core/analyzer.js";
import { createServer } from "../src/mcp/server.js";

const outlineSchema = z.object({
  snapshotHash: z.string(),
  sections: z.array(z.object({ id: z.string() })),
});
const readSchema = z.object({ sections: z.string(), receipt: z.object({ deliveredTokens: z.number() }) });
const receiptSchema = z.object({ deliveredTokens: z.number(), partial: z.boolean(), intent: z.string().optional() });

export async function connectMeter(report: XRayReport) {
  const server = createServer(async () => report);
  const client = new Client({ name: "answer-evaluation", version: "2" });
  const [c, s] = InMemoryTransport.createLinkedPair();
  let active: { request: number; response: number } | undefined;
  for (const [transport, field] of [[c, "request"], [s, "response"]] as const) {
    const send = transport.send.bind(transport);
    transport.send = (message, options) => {
      if (active) active[field] += countTokens(JSON.stringify(message));
      return send(message, options);
    };
  }
  await Promise.all([client.connect(c), server.connect(s)]);
  async function call(name: string, args: Record<string, unknown>) {
    const meter = { request: 0, response: 0 };
    active = meter;
    try {
      const result = await client.callTool({ name, arguments: args });
      if (!Array.isArray(result.content) || result.content[0]?.type !== "text" || result.isError) {
        throw new Error(`${name}: ${JSON.stringify(result.content)}`);
      }
      return { result, meter };
    } finally { active = undefined; }
  }
  function content(result: Awaited<ReturnType<typeof call>>["result"], index: number) {
    const item = Array.isArray(result.content) ? result.content[index] : undefined;
    if (item?.type !== "text") throw new Error(`Missing text block ${index}`);
    return z.string().parse(item.text);
  }
  return {
    async twoStep(url: string, query: string, maxSections = 5) {
      const outline = await call("inspect_outline", { url, query, maxSections });
      const parsed = outlineSchema.parse(JSON.parse(content(outline.result, 0)));
      const sectionIds = parsed.sections.map(section => section.id);
      if (!sectionIds.length) return { text: "", outline: outline.meter, read: {request: 0, response: 0}, sectionIds };
      const read = await call("read_sections", { url, snapshotHash: parsed.snapshotHash, sectionIds, maxTokens: 8000 });
      const { sections } = readSchema.parse(JSON.parse(content(read.result, 0)));
      return { text: sections, outline: outline.meter, read: read.meter, sectionIds };
    },
    async oneStep(url: string, query: string, maxSections = 5) {
      const read = await call("read_relevant", { url, query, ...(maxSections === 5 ? {} : { maxSections }) });
      const text = content(read.result, 0);
      const receipt = receiptSchema.parse(JSON.parse(content(read.result, 1)));
      if (receipt.deliveredTokens !== countTokens(text) || receipt.deliveredTokens > 8000) {
        throw new Error("Incorrect one-step receipt or payload exceeded cap");
      }
      return { text, read: read.meter, intent: receipt.intent };
    },
    async adaptive(url: string, query: string, intent?: "summary") {
      const read = await call("read_adaptive", { url, query, ...(intent ? { intent } : {}) });
      const text = content(read.result, 0);
      const receipt = receiptSchema.extend({ strategy: z.enum(["full", "body", "sections", "digest"]) })
        .parse(JSON.parse(content(read.result, 1)));
      if (receipt.deliveredTokens !== countTokens(text)) throw new Error("Incorrect adaptive receipt");
      return { text, read: read.meter, strategy: receipt.strategy };
    },
    async close() { await client.close(); await server.close(); },
  };
}
