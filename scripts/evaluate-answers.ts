import { randomInt, randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { JSDOM } from "jsdom";
import { z } from "zod";
import { analyzeFetched, countTokens, fetchHtml, type FetchResult } from "../src/core/analyzer.js";
import { createServer } from "../src/mcp/server.js";
import { answerQuestions } from "./answer-questions.js";
import { normalizeVisible, sha256 } from "./evidence-block.js";

const arms = ["full", "top-5"] as const;
const gate = { questions: 100, perFamily: 20, accuracy: 0.95, familyAccuracy: 0.9, maxLoss: 0.05, savings: 0.3 };
const outcomes = z.enum(["correct", "partial", "incorrect", "abstained"]);
type Outcome = z.infer<typeof outcomes>;
type Case = { id: string; questionId: string; arm: typeof arms[number]; promptTokens: number };
type Pair = { family: string; full: Outcome; "top-5": Outcome };
const policy = { maxSections: 5, maxTokens: 8000 };
const outlineSchema = z.object({ snapshotHash: z.string(), sections: z.array(z.object({ id: z.string() })) });
const sectionSchema = z.object({ sections: z.string() });
const answerSchema = z.object({ id: z.string(), answer: z.string().trim().min(1) });
const gradeSchema = z.object({ id: z.string(), outcome: outcomes, reason: z.string().trim().min(1) });
const modelSchema = z.object({ model: z.string().trim().min(1), settings: z.string().trim().min(1) });
const manifestHash = () => sha256(JSON.stringify({ questions: answerQuestions, gate, policy }));

export function scorePairs(pairs: Pair[], savings: number) {
  const summarize = (items: Pair[]) => {
    const fullCorrect = items.filter(item => item.full === "correct").length;
    const top5Correct = items.filter(item => item["top-5"] === "correct").length;
    return {
      questions: items.length, fullCorrect, top5Correct,
      fullAccuracy: fullCorrect / items.length, top5Accuracy: top5Correct / items.length,
      regressions: items.filter(item => item.full === "correct" && item["top-5"] !== "correct").length,
      improvements: items.filter(item => item.full !== "correct" && item["top-5"] === "correct").length,
    };
  };
  if (!pairs.length) throw new Error("Cannot score an empty evaluation");
  const overall = summarize(pairs);
  const byFamily = Object.fromEntries([...new Set(pairs.map(item => item.family))]
    .map(family => [family, summarize(pairs.filter(item => item.family === family))]));
  const hasCoverage = overall.questions >= gate.questions
    && Object.values(byFamily).every(row => row.questions >= gate.perFamily);
  const meetsObservedThresholds = overall.top5Accuracy >= gate.accuracy
    && overall.fullCorrect - overall.top5Correct <= gate.maxLoss * overall.questions
    && Object.values(byFamily).every(row => row.top5Accuracy >= gate.familyAccuracy)
    && savings >= gate.savings;
  return { overall, byFamily, savings, hasCoverage, meetsObservedThresholds, passes: hasCoverage && meetsObservedThresholds };
}

function shuffle<T>(values: T[]): T[] {
  for (let i = values.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [values[i], values[j]] = [values[j], values[i]];
  }
  return values;
}

function prompt(question: string, context: string) {
  return [
    "Answer the question using only the supplied documentation. Do not browse or use tools.",
    "If the supplied documentation does not support an answer, say that. Answer in at most three sentences.",
    `Question: ${question}`, "Documentation:", context,
  ].join("\n\n");
}

function validateIds<T extends { id: string }>(expected: string[], rows: T[]) {
  const indexed = new Map(rows.map(row => [row.id, row]));
  if (indexed.size !== rows.length || rows.length !== expected.length || expected.some(id => !indexed.has(id))) {
    throw new Error("Expected exactly one record for each blinded ID, without duplicates or extra IDs");
  }
  return indexed;
}

async function run(command: string, dir: string) {
  const path = (name: string) => `${dir}/${name}.json`;
  const read = async (name: string): Promise<unknown> => JSON.parse(await readFile(path(name), "utf8"));
  const write = (name: string, data: unknown) =>
    writeFile(path(name), JSON.stringify(data, null, 2) + "\n", { flag: "wx" });
  type Frozen = { manifestHash: string; pages: Record<string, { hash: string; fetched: FetchResult }> };
  type Prepared = {
    manifestHash: string; cases: Case[]; markdownTokens: number; rpcTokens: number;
    moreTokensThanFullMarkdown: number;
  };
  if (command === "freeze") {
    const pages = new Map<string, Frozen["pages"][string]>();
    const invalid: string[] = [];
    for (const url of new Set(answerQuestions.map(q => q.url))) {
      const fetched = await fetchHtml(url);
      if (fetched.partial) throw new Error(`Partial source: ${url}`);
      const dom = new JSDOM(fetched.html);
      try {
        const doc = dom.window.document;
        const content = doc.querySelector("main, [role=main], article") ?? doc.body;
        content.querySelectorAll("script, style, nav, footer, header").forEach(node => node.remove());
        const text = normalizeVisible(content.textContent ?? "").toLowerCase().replace(/[\u2018\u2019]/g, "'");
        for (const q of answerQuestions.filter(q => q.url === url)) {
          const missing = q.anchors.filter(anchor => !text.includes(anchor.toLowerCase()));
          if (missing.length) invalid.push(`${q.id} (${url}): source anchors not found: ${missing.join(", ")}`);
        }
        if (invalid.length) throw new Error(invalid.join("\n"));
      } finally { dom.window.close(); }
      pages.set(url, { hash: sha256(fetched.html), fetched });
    }
    await mkdir(dir, { recursive: false });
    await write("frozen", { frozenAt: new Date().toISOString(), manifestHash: manifestHash(),
      pages: Object.fromEntries(pages) });
    console.log(`Frozen ${answerQuestions.length} questions across ${pages.size} pages.`);
    return;
  }

  if (command === "prepare") {
    const frozen = await read("frozen") as Frozen;
    if (frozen.manifestHash !== manifestHash()) throw new Error("Frozen evaluation manifest does not match");
    const cases: Case[] = [];
    const prompts: { id: string; prompt: string }[] = [];
    let markdownTokens = 0, rpcTokens = 0, moreTokensThanFullMarkdown = 0;
    for (const [url, { hash, fetched }] of Object.entries(frozen.pages)) {
      if (fetched.partial || hash !== sha256(fetched.html)) throw new Error(`Invalid snapshot: ${url}`);
      const report = analyzeFetched(fetched);
      const server = createServer(async () => report);
      const client = new Client({ name: "answer-evaluation", version: "1" });
      const transports = InMemoryTransport.createLinkedPair();
      let active = false;
      let questionRpcTokens = 0;
      for (const transport of transports) {
        const send = transport.send.bind(transport);
        transport.send = (message, options) => {
          if (active) questionRpcTokens += countTokens(JSON.stringify(message));
          return send(message, options);
        };
      }
      await Promise.all([client.connect(transports[0]), server.connect(transports[1])]);
      async function call(name: string, args: Record<string, unknown>): Promise<unknown> {
        const result = await client.callTool({ name, arguments: { url, ...args } });
        if (!Array.isArray(result.content) || result.content[0]?.type !== "text") throw new Error(`Invalid ${name} response`);
        if (result.isError) throw new Error(`${name}: ${result.content[0].text}`);
        return JSON.parse(result.content[0].text);
      }
      try {
        for (const q of answerQuestions.filter(q => q.url === url)) {
          questionRpcTokens = 0;
          active = true;
          const outline = outlineSchema.parse(await call("inspect_outline", { query: q.question, maxSections: policy.maxSections }));
          const sectionIds = outline.sections.map(section => section.id);
          const selected = sectionIds.length ? sectionSchema.parse(await call("read_sections", {
            sectionIds, snapshotHash: outline.snapshotHash, maxTokens: policy.maxTokens,
          })).sections : "";
          active = false;
          if (countTokens(selected) > policy.maxTokens) throw new Error(`Payload cap exceeded: ${q.id}`);
          const contexts = { full: report.markdown, "top-5": selected };
          for (const arm of arms) {
            const id = randomUUID();
            const text = prompt(q.question, contexts[arm]);
            cases.push({ id, questionId: q.id, arm, promptTokens: countTokens(text) });
            prompts.push({ id, prompt: text });
          }
          markdownTokens += report.markdownTokens;
          rpcTokens += questionRpcTokens;
          if (questionRpcTokens > report.markdownTokens) moreTokensThanFullMarkdown++;
        }
      } finally {
        await client.close();
        await server.close();
      }
    }
    if (!markdownTokens || cases.length !== answerQuestions.length * arms.length) throw new Error("Incomplete frozen evaluation");
    await write("prepared-private", { manifestHash: manifestHash(), cases, markdownTokens, rpcTokens,
      moreTokensThanFullMarkdown } satisfies Prepared);
    await write("prompts", shuffle(prompts));
    console.log(JSON.stringify({ prompts: prompts.length, markdownTokens, rpcTokens, moreTokensThanFullMarkdown,
      savings: 1 - rpcTokens / markdownTokens }, null, 2));
    return;
  }

  const prepared = await read("prepared-private") as Prepared;
  if (prepared.manifestHash !== manifestHash()) throw new Error("Prepared evaluation manifest does not match");
  const ids = prepared.cases.map(item => item.id);
  const { model, settings, answers } = modelSchema.extend({ answers: z.array(answerSchema) }).parse(await read("answers"));
  const byId = validateIds(ids, answers);
  const answersHash = sha256(JSON.stringify({ model, settings, answers: ids.map(id => byId.get(id)) }));
  const questions = new Map(answerQuestions.map(q => [q.id, q]));
  if (command === "blind") {
    await write("review", {
      answersHash,
      instructions: "Grade factual correctness against the official document and the rubric. Accept equivalent wording. Mark correct only if every required fact is accurate and no material incorrect claim is added. Use partial for a correct but incomplete answer, incorrect for a materially false answer, and abstained for a refusal or no answer. Record a reason for each ID. Do not inspect prompts, prepared-private.json, or compare outcomes with another reviewer before submitting.",
      items: shuffle(prepared.cases.map(item => {
        const q = questions.get(item.questionId);
        if (!q) throw new Error(`Unknown question: ${item.questionId}`);
        return { id: item.id, question: q.question, url: q.url, required: q.required, answer: byId.get(item.id)?.answer };
      })),
    });
    return;
  }

  const review = z.object({ answersHash: z.string(), items: z.array(z.object({ id: z.string() }).passthrough()) })
    .parse(await read("review"));
  if (review.answersHash !== answersHash) throw new Error("Answers changed after the review packet was generated");
  const reviews = await Promise.all(["grades-a", "grades-b"].map(async name => {
    const input = z.object({ reviewer: z.string().trim().min(1), grades: z.array(gradeSchema) }).parse(await read(name));
    return { reviewer: input.reviewer, grades: validateIds(ids, input.grades) };
  }));
  if (reviews[0].reviewer === reviews[1].reviewer) throw new Error("Two independent reviewers are required");
  const disagreements = ids.filter(id => reviews[0].grades.get(id)?.outcome !== reviews[1].grades.get(id)?.outcome);
  const agreement = 1 - disagreements.length / ids.length;
  let finalGrades = reviews[0].grades;
  if (disagreements.length) {
    if (command === "disagreements") {
      await write("review-disagreements", { answersHash, items: review.items.filter(item => disagreements.includes(item.id)) });
      return;
    }
    const adjudication = z.object({ reviewer: z.string().trim().min(1), grades: z.array(gradeSchema) })
      .parse(await read("adjudication"));
    if (reviews.some(review => review.reviewer === adjudication.reviewer)) throw new Error("Use a third reviewer to adjudicate");
    finalGrades = new Map([...finalGrades, ...validateIds(disagreements, adjudication.grades)]);
  } else if (command === "disagreements") {
    console.log("Reviewers agreed on all answers; no adjudication needed.");
    return;
  }
  const rows = answerQuestions.map(q => {
    const outcomesForQuestion = arms.map(arm => {
      const item = prepared.cases.find(entry => entry.questionId === q.id && entry.arm === arm);
      const outcome = item && finalGrades.get(item.id)?.outcome;
      if (!outcome) throw new Error(`Missing grade: ${q.id} (${arm})`);
      return outcome;
    });
    return { id: q.id, family: q.family, full: outcomesForQuestion[0], "top-5": outcomesForQuestion[1] };
  });
  const stats = scorePairs(rows, 1 - prepared.rpcTokens / prepared.markdownTokens);
  const generation = Object.fromEntries(arms.map(arm => {
    const cases = prepared.cases.filter(item => item.arm === arm);
    return [arm, {
      inputTextTokens: cases.reduce((sum, item) => sum + item.promptTokens, 0),
      outputTextTokens: cases.reduce((sum, item) => sum + countTokens(byId.get(item.id)!.answer), 0),
    }];
  }));
  const result = { manifestHash: manifestHash(), answersHash, model, settings, agreement, disputes: disagreements.length,
    mcp: { rpcTokens: prepared.rpcTokens, fullMarkdownTokens: prepared.markdownTokens,
      moreTokensThanFullMarkdown: prepared.moreTokensThanFullMarkdown },
    generation, gate, ...stats, rows };
  await write("results", result);
  console.log(JSON.stringify(stats, null, 2));
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [, , command, dir] = process.argv;
  if (!["freeze", "prepare", "blind", "disagreements", "score"].includes(command) || !dir) {
    console.error("Usage: benchmark:answers -- <freeze|prepare|blind|disagreements|score> <run-dir>");
    process.exitCode = 1;
  } else {
    run(command, dir).catch(error => { console.error(error); process.exitCode = 1; });
  }
}
