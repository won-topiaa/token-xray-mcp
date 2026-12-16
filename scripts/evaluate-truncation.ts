// Adds "fetch the page, keep the first N characters" arms (like an agent's web_fetch max_length) to an already
// graded holdout. Prompts identical to the graded full-Markdown prompt reuse its grade; all others are answered
// by the same answer model and graded blind by two different judge models plus an adjudicator.
import { randomInt, randomUUID } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { z } from "zod";
import { readAdaptive } from "../src/client/adaptive.js";
import { analyzeFetched, countTokens } from "../src/core/analyzer.js";
import { prompt, judgeInstructions } from "./answer-prompt.js";
import { evaluationModels, mapConcurrent, retryModel } from "./answer-model.js";
import { sha256 } from "./evidence-block.js";
import type { FrozenHoldoutPage } from "./freeze-answer-holdout.js";

const limits = (process.env.TRUNCATION_LIMITS ?? "5000,20000").split(",").map(Number);
const outcomes = z.enum(["correct", "partial", "incorrect", "abstained"]);
const grade = z.object({ id: z.string(), outcome: outcomes, reason: z.string().min(1) });
const reviewSchema = z.object({ grades: z.array(grade) });
type Job = { id: string; questionId: string; limit: number; prompt: string };
type Plan = { hash: string; jobs: Job[]; reused: { questionId: string; limit: number }[];
  tokens: Record<string, { full: number; truncated: Record<number, number> }> };

export function truncate(markdown: string, limit: number) {
  if (markdown.length <= limit) return markdown;
  return `${markdown.slice(0, limit)}\n\n[Content truncated at ${limit} characters; ${markdown.length - limit} characters remain.]`;
}

const shuffle = <T>(items: T[]) => {
  for (let i = items.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [items[i], items[j]] = [items[j], items[i]];
  }
  return items;
};
const sameIds = (a: string[], b: string[]) => a.length === b.length && new Set(b).size === b.length && b.every(id => a.includes(id));

async function main(command: string, holdout: string, out: string) {
  const read = async <T>(dir: string, name: string): Promise<T> => JSON.parse(await readFile(`${dir}/${name}.json`, "utf8"));
  const save = (name: string, data: unknown) => writeFile(`${out}/${name}.json`, JSON.stringify(data, null, 2) + "\n", { flag: "wx" });
  const frozen = await read<{ hash: string; pages: FrozenHoldoutPage[] }>(holdout, "frozen");
  const graded = await read<{ jobs: { id: string; questionId: string; arm: string; prompt: string }[] }>(holdout, "prepared");

  if (command === "prepare") {
    const plan: Plan = { hash: frozen.hash, jobs: [], reused: [], tokens: {} };
    for (const page of frozen.pages) {
      const { markdown } = analyzeFetched(page.fetched);
      for (const q of page.questions) {
        const full = graded.jobs.find(j => j.questionId === q.id && j.arm === "full");
        if (full?.prompt !== prompt(q.question, markdown)) throw new Error(`Full prompt no longer reproduces: ${q.id}`);
        plan.tokens[q.id] = { full: countTokens(markdown), truncated: {} };
        for (const limit of limits) {
          const text = truncate(markdown, limit);
          plan.tokens[q.id].truncated[limit] = countTokens(text);
          if (text === markdown) plan.reused.push({ questionId: q.id, limit });
          else plan.jobs.push({ id: randomUUID(), questionId: q.id, limit, prompt: prompt(q.question, text) });
        }
      }
    }
    shuffle(plan.jobs);
    await save("plan", plan);
    console.log(`${plan.jobs.length} truncated prompts to answer; ${plan.reused.length} identical to full Markdown.`);
    return;
  }
  const plan = await read<Plan>(out, "plan");
  if (plan.hash !== frozen.hash) throw new Error("Plan does not match holdout");

  if (command === "answers") {
    const answers = await mapConcurrent(plan.jobs, Number(process.env.HOLDOUT_ANSWER_CONCURRENCY ?? 6), async (job, i) => {
      const name = `answer-${job.id}`;
      try { return await read<{ id: string; answer: string; model: string }>(out, name); } catch (error) {
        if (!(error instanceof Error && "code" in error && error.code === "ENOENT")) throw error;
      }
      const reply = await retryModel(evaluationModels.answerer, job.prompt);
      const row = { id: job.id, answer: z.string().min(1).parse(reply.result), model: reply.model, signature: sha256(job.prompt) };
      await save(name, row);
      if (i % 25 === 0) console.log(`Answered ${i + 1} of ${plan.jobs.length}`);
      return row;
    });
    if (new Set(answers.map(a => a.model)).size !== 1) throw new Error("Answer model changed during run");
    await save("answers", { answers });
    return;
  }
  const { answers } = await read<{ answers: { id: string; answer: string; model: string }[] }>(out, "answers");
  if (!sameIds(plan.jobs.map(j => j.id), answers.map(a => a.id))) throw new Error("Incomplete answers");
  const answerById = new Map(answers.map(a => [a.id, a.answer]));
  const packet = (page: FrozenHoldoutPage, only?: Set<string>) => {
    const qs = new Map(page.questions.map(q => [q.id, q]));
    return shuffle(plan.jobs.filter(j => qs.has(j.questionId) && (!only || only.has(j.id))).map(j => {
      const q = qs.get(j.questionId)!;
      return { id: j.id, question: { id: q.id, question: q.question, category: q.category, required: q.required, quotes: q.quotes },
        answer: answerById.get(j.id) };
    }));
  };
  const judge = async (name: string, model: string, only?: Set<string>, extra = "") => {
    const reviews = await mapConcurrent(frozen.pages, 8, async page => {
      const cases = packet(page, only);
      if (!cases.length) return { model, grades: [] as z.infer<typeof grade>[] };
      const file = `${name}-${page.questions[0].id}`;
      try { return await read<{ model: string; grades: z.infer<typeof grade>[] }>(out, file); } catch (error) {
        if (!(error instanceof Error && "code" in error && error.code === "ENOENT")) throw error;
      }
      let issue = "";
      for (let attempt = 0; attempt < 3; attempt++) {
        const reply = await retryModel(model, `${judgeInstructions}${extra}\n\nFrozen source (${page.url}):\n${page.source}\n\nBlinded answers:\n${JSON.stringify(cases)}${issue}`,
          z.toJSONSchema(reviewSchema));
        const result = reviewSchema.parse(reply.result);
        if (sameIds(cases.map(c => c.id), result.grades.map(g => g.id))) {
          const review = { model: reply.model, grades: result.grades };
          await save(file, review);
          return review;
        }
        issue = "\n\nYour previous response was rejected: grade every answer ID exactly once.";
      }
      throw new Error(`Invalid ${name} review: ${page.url}`);
    });
    const models = [...new Set(reviews.filter(r => r.grades.length).map(r => r.model))];
    if (models.length !== 1) throw new Error(`${name} model changed during run`);
    await save(name, { model: models[0], grades: reviews.flatMap(r => r.grades) });
  };
  if (command === "judge-a") return judge("judge-a", evaluationModels.judgeA);
  if (command === "judge-b") return judge("judge-b", evaluationModels.judgeB);

  const [a, b] = await Promise.all([read<{ model: string; grades: z.infer<typeof grade>[] }>(out, "judge-a"),
    read<{ model: string; grades: z.infer<typeof grade>[] }>(out, "judge-b")]);
  if (a.model === b.model) throw new Error("Judges must be different models");
  const second = new Map(b.grades.map(g => [g.id, g.outcome]));
  const disputed = new Set(a.grades.filter(g => second.get(g.id) !== g.outcome).map(g => g.id));
  if (command === "adjudicate") {
    return judge("adjudication", evaluationModels.adjudicator, disputed,
      "\n\nTwo blind reviewers disagreed on these answers. Independently regrade each one.");
  }
  if (command !== "score") throw new Error(`Unknown command ${command}`);

  const adjudication = disputed.size ? await read<{ model: string; grades: z.infer<typeof grade>[] }>(out, "adjudication") : { model: "", grades: [] };
  const final = new Map([...a.grades.map(g => [g.id, g.outcome] as const), ...adjudication.grades.map(g => [g.id, g.outcome] as const)]);
  const results = await read<{ rows: { question: string; category: string; family: string; valid: boolean;
    full: { outcome: string }; optimized: { outcome: string }; cost: { id: string; full: number; adaptive?: number } }[] }>(holdout, "results");
  const byId = new Map(results.rows.map(r => [r.cost.id, r]));
  const fullJobs = new Map(graded.jobs.filter(j => j.arm === "full").map(j => [j.questionId, j]));
  const oneStep = new Map(graded.jobs.filter(j => j.arm === "one-step").map(j => [j.questionId, j]));
  type Row = { id: string; family: string; category: string; valid: boolean; full: string; sections: string;
    truncated: Record<number, string | undefined>; adaptive?: string; adaptiveRoute: string; adaptiveReason: string;
    tokens: { full: number; truncated: Record<number, number>; adaptive: number } };
  const rows: Row[] = [];
  for (const page of frozen.pages) {
    const report = analyzeFetched(page.fetched);
    for (const q of page.questions) {
      const r = byId.get(q.id);
      if (!r) throw new Error(`Missing graded row ${q.id}`);
      const truncated = Object.fromEntries(limits.map(limit => {
        if (plan.reused.some(x => x.questionId === q.id && x.limit === limit)) return [limit, r.full.outcome];
        const job = plan.jobs.find(j => j.questionId === q.id && j.limit === limit)!;
        return [limit, final.get(job.id)];
      }));
      // The current adaptive policy sends either the graded full prompt or the graded one-step prompt.
      const adaptive = await readAdaptive(report, { query: q.question });
      const sent = prompt(q.question, adaptive.markdown);
      // Sets graded before a routing change may have no graded prompt for the current route.
      const route = sent === fullJobs.get(q.id)?.prompt ? "full" : sent === oneStep.get(q.id)?.prompt ? "sections" : "ungraded";
      rows.push({ id: q.id, family: page.family, category: q.category, valid: r.valid, full: r.full.outcome,
        sections: r.optimized.outcome, truncated,
        adaptive: route === "full" ? r.full.outcome : route === "sections" ? r.optimized.outcome : undefined,
        adaptiveRoute: route, adaptiveReason: adaptive.reason, tokens: { ...plan.tokens[q.id], adaptive: adaptive.receipt.selectedCostTokens } });
    }
  }
  const tally = (items: typeof rows) => {
    const valid = items.filter(r => r.valid);
    const correct = (pick: (r: typeof rows[number]) => string | undefined) => valid.filter(r => pick(r) === "correct").length;
    return { questions: items.length, valid: valid.length, full: correct(r => r.full),
      ...Object.fromEntries(limits.map(l => [`truncated${l}`, correct(r => r.truncated[l])])),
      adaptive: correct(r => r.adaptive), adaptiveUngraded: items.filter(r => r.adaptiveRoute === "ungraded").length,
      tokens: { full: items.reduce((s, r) => s + r.tokens.full, 0), adaptive: items.reduce((s, r) => s + r.tokens.adaptive, 0),
        ...Object.fromEntries(limits.map(l => [`truncated${l}`, items.reduce((s, r) => s + r.tokens.truncated[l], 0)])) },
      truncatedPages: Object.fromEntries(limits.map(l => [l, items.filter(r => r.tokens.truncated[l] !== r.tokens.full).length])) };
  };
  const group = (key: (r: typeof rows[number]) => string) =>
    Object.fromEntries([...new Set(rows.map(key))].map(k => [k, tally(rows.filter(r => key(r) === k))]));
  const summary = { holdout, answerer: answers[0]?.model, judges: [a.model, b.model], adjudicator: adjudication.model,
    judgeAgreement: 1 - disputed.size / a.grades.length, overall: tally(rows), categories: group(r => r.category), families: group(r => r.family) };
  await save("results", { ...summary, rows });
  console.log(JSON.stringify(summary, null, 2));
}

const [, , command, holdout, out] = process.argv;
if (!command || !holdout || !out) {
  console.error("Usage: evaluate-truncation <prepare|answers|judge-a|judge-b|adjudicate|score> <graded-holdout-dir> <out-dir>");
  process.exitCode = 1;
} else {
  main(command, holdout, out).catch(error => { console.error(error); process.exitCode = 1; });
}
