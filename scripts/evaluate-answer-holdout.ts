import { randomInt, randomUUID } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { marked } from "marked";
import { z } from "zod";
import { readAdaptive } from "../src/client/adaptive.js";
import { analyzeFetched, countTokens } from "../src/core/analyzer.js";
import { containsQuote, evaluationModels, mapConcurrent, retryModel, sourceText } from "./answer-model.js";
import { sha256 } from "./evidence-block.js";
import type { FrozenHoldoutPage } from "./freeze-answer-holdout.js";
import { connectMeter } from "./meter-mcp-read.js";
import { contextBoundary, judgeInstructions as instructions, prompt } from "./answer-prompt.js";
import { summaryBodyMarkdown } from "../src/mcp/server.js";

const baseArms = ["full", "one-step", "no-doc"] as const;
type Arm = typeof baseArms[number] | "summary-body" | "adaptive";
type Frozen = { hash: string; pages: FrozenHoldoutPage[] };
type PairedCost = { id: string; full: number; adaptive: number; strategy: "full" | "body" | "sections" | "digest"; sharedPrompt: boolean };
type Prepared = { hash: string; jobs: { id: string; questionId: string; arm: Arm; prompt: string }[];
  adaptiveTool?: "read_adaptive";
  declaredSummary?: true;
  summaryBodyTest?: true;
  pairedCosts?: PairedCost[];
  costs: { id: string; full: number; old: number; optimized: number; adaptive?: number; adaptiveRoute?: "full" | "sections" | "body";
    automatic?: { tokens: number; route: "full" | "sections" } }[] };
type Answers = { hash: string; answers: { id: string; answer: string; model: string }[] };
const outcomes = z.enum(["correct", "partial", "incorrect", "abstained"]);
const grade = z.object({ id: z.string(), outcome: outcomes, reason: z.string().min(1) });
const reviewSchema = z.object({ grades: z.array(grade), rubricFlags: z.array(z.object({ questionId: z.string(), reason: z.string().min(1) })) });
type Review = z.infer<typeof reviewSchema> & { model: string };
const adjudicationSchema = z.object({ grades: z.array(grade), invalid: z.array(z.object({ questionId: z.string(), reason: z.string().min(1) })) });
type Adjudication = z.infer<typeof adjudicationSchema> & { models: string[] };

function shuffle<T>(items: T[]) {
  for (let i = items.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [items[i], items[j]] = [items[j], items[i]];
  }
  return items;
}

function sameIds(expected: string[], actual: string[]) {
  return expected.length === actual.length && new Set(actual).size === actual.length
    && actual.every(id => expected.includes(id));
}

async function main(command: string, dir: string, option?: string) {
  const useMcpAdaptive = option !== undefined;
  const declareSummary = option === "--mcp-declared-summary";
  const summaryBodyTest = option === "--mcp-summary-body";
  const paired = option === "--mcp-paired";
  const read = async <T>(name: string): Promise<T> => JSON.parse(await readFile(`${dir}/${name}.json`, "utf8"));
  const save = (name: string, data: unknown) =>
    writeFile(`${dir}/${name}.json`, JSON.stringify(data, null, 2) + "\n", { flag: "wx" });
  const frozen = await read<Frozen>("frozen");
  if (frozen.hash !== sha256(JSON.stringify(frozen.pages.map(p => [p.url, p.hash, p.questions])))
    || frozen.pages.some(p => p.fetched.partial || sha256(p.fetched.html) !== p.hash
      || sourceText(p.fetched.html, p.sourceFormat === "heading-hierarchy-v1") !== p.source)) {
    throw new Error("Frozen snapshots, questions or source text changed");
  }
  const questions = frozen.pages.flatMap(p => p.questions.map(q => ({ ...q, family: p.family })));
  if (new Set(questions.map(q => q.id)).size !== questions.length) throw new Error("Duplicate question IDs");

  if (command === "prepare") {
    const prepared: Prepared = { hash: frozen.hash, jobs: [], costs: [],
      ...(useMcpAdaptive ? { adaptiveTool: "read_adaptive" } : {}),
      ...(declareSummary ? { declaredSummary: true } : {}),
      ...(summaryBodyTest ? { summaryBodyTest: true } : {}),
      ...(paired ? { pairedCosts: [] } : {}) };
    for (const page of frozen.pages) {
      const report = analyzeFetched(page.fetched);
      if (report.partial) throw new Error(`Partial extraction: ${page.url}`);
      const meter = await connectMeter(report);
      try {
        for (const q of page.questions) {
          if (prepared.pairedCosts) {
            const adaptive = await meter.adaptive(page.url, q.question);
            const fullPrompt = prompt(q.question, report.markdown);
            const adaptivePrompt = prompt(q.question, adaptive.text);
            const sharedPrompt = fullPrompt === adaptivePrompt;
            prepared.pairedCosts.push({ id: q.id, full: report.markdownTokens, adaptive: adaptive.read.request + adaptive.read.response,
              strategy: adaptive.strategy, sharedPrompt });
            prepared.jobs.push({ id: randomUUID(), questionId: q.id, arm: "full", prompt: fullPrompt });
            if (!sharedPrompt) prepared.jobs.push({ id: randomUUID(), questionId: q.id, arm: "adaptive", prompt: adaptivePrompt });
            continue;
          }
          const old = await meter.twoStep(page.url, q.question);
          const one = await meter.oneStep(page.url, q.question);
          // Positional and summary routing intentionally differ from keyword outline + read_sections.
          if (!one.intent && old.text !== one.text) throw new Error(`One-step evidence changed: ${q.id}`);
          const optimized = one.read.request + one.read.response;
          // The adaptive route sends exactly the full or ranked prompt, so it inherits that arm's blind grade.
          const mcpAdaptive = (intent?: "summary") =>
            meter.adaptive(page.url, q.question, intent).then(({ text, strategy, read }) => ({
              markdown: text, strategy, cost: read.request + read.response,
            }));
          const automatic = useMcpAdaptive
            ? await mcpAdaptive()
            : await readAdaptive(report, { query: q.question }).then(result => ({
              markdown: result.markdown, strategy: result.strategy, cost: result.receipt.selectedCostTokens,
            }));
          const declared = (declareSummary || summaryBodyTest) && q.category === "summary";
          const adaptive = declared ? await mcpAdaptive("summary") : automatic;
          const expectedAdaptiveMarkdown = adaptive.strategy === "full" ? report.markdown
            : adaptive.strategy === "body" ? summaryBodyMarkdown(report) : one.text;
          const expectedAutomaticMarkdown = automatic.strategy === "full" ? report.markdown
            : automatic.strategy === "body" ? summaryBodyMarkdown(report) : one.text;
          if (adaptive.markdown !== expectedAdaptiveMarkdown
            || automatic.markdown !== expectedAutomaticMarkdown
            || (declareSummary && declared && adaptive.strategy !== "full")
            || (summaryBodyTest && declared && adaptive.strategy !== "body")
            || (!useMcpAdaptive && adaptive.strategy === "sections" && adaptive.cost !== optimized)) {
            throw new Error(`Adaptive preflight diverged from metered arms: ${q.id}`);
          }
          prepared.costs.push({ id: q.id, full: report.markdownTokens,
            old: old.outline.request + old.outline.response + old.read.request + old.read.response,
            optimized, adaptive: adaptive.cost,
            adaptiveRoute: adaptive.strategy === "full" ? "full" : adaptive.strategy === "body" ? "body" : "sections",
            ...(declareSummary ? { automatic: { tokens: automatic.cost,
              route: automatic.strategy === "full" ? "full" : "sections" } } : {}) });
          const context = { full: report.markdown, "one-step": one.text, "no-doc": undefined };
          for (const arm of baseArms) prepared.jobs.push({ id: randomUUID(), questionId: q.id, arm, prompt: prompt(q.question, context[arm]) });
          if (summaryBodyTest && q.category === "summary") prepared.jobs.push({
            id: randomUUID(), questionId: q.id, arm: "summary-body", prompt: prompt(q.question, summaryBodyMarkdown(report)),
          });
        }
      } finally { await meter.close(); }
    }
    shuffle(prepared.jobs);
    await save("prepared", prepared);
    console.log(`Prepared ${prepared.jobs.length} randomized prompts.`);
    return;
  }

  const prepared = await read<Prepared>("prepared");
  const expectedJobCount = prepared.pairedCosts
    ? questions.length + prepared.pairedCosts.filter(c => !c.sharedPrompt).length
    : baseArms.length * questions.length + (prepared.summaryBodyTest ? questions.filter(q => q.category === "summary").length : 0);
  if (prepared.hash !== frozen.hash || prepared.jobs.length !== expectedJobCount) throw new Error("Invalid prompt set");
  if (prepared.pairedCosts) {
    if (!sameIds(questions.map(q => q.id), prepared.pairedCosts.map(c => c.id))) throw new Error("Invalid paired costs");
    for (const { id, sharedPrompt } of prepared.pairedCosts) {
      if (!sameIds(sharedPrompt ? ["full"] : ["full", "adaptive"],
        prepared.jobs.filter(job => job.questionId === id).map(job => job.arm))) throw new Error(`Invalid paired prompts: ${id}`);
    }
  }
  const ids = prepared.jobs.map(job => job.id);
  if (command === "answers") {
    const concurrency = Number(process.env.HOLDOUT_ANSWER_CONCURRENCY ?? 7);
    if (!Number.isInteger(concurrency) || concurrency < 1) throw new Error("HOLDOUT_ANSWER_CONCURRENCY must be a positive integer");
    const answers = await mapConcurrent(prepared.jobs, concurrency, async (job, i) => {
      const name = `answer-${job.id}`;
      const signature = sha256(job.prompt);
      try {
        const row = await read<Answers["answers"][number] & { signature?: string }>(name);
        if (row.id !== job.id || !row.answer.trim() || (row.signature !== undefined && row.signature !== signature)) {
          throw new Error(`Saved answer does not match ${job.id}`);
        }
        return row;
      } catch (error) {
        if (!(error instanceof Error && "code" in error && error.code === "ENOENT")) throw error;
        const answer = await retryModel(evaluationModels.answerer, job.prompt);
        const row = { id: job.id, answer: z.string().min(1).parse(answer.result), model: answer.model, signature };
        await save(name, row);
        if (i % 25 === 0) console.log(`Generated prompt ${i + 1} of ${ids.length}`);
        return row;
      }
    });
    if (new Set(answers.map(row => row.model)).size !== 1) throw new Error("Answer model changed during run");
    await save("answers", { hash: frozen.hash, answers } satisfies Answers);
    return;
  }
  const { answers, hash } = await read<Answers>("answers");
  if (hash !== frozen.hash || !sameIds(ids, answers.map(a => a.id))) throw new Error("Invalid answer set");
  const answerById = new Map(answers.map(a => [a.id, a.answer]));
  const packet = (page: FrozenHoldoutPage, only?: string[]) => {
    const qs = new Map(page.questions.map(q => [q.id, q]));
    return shuffle(prepared.jobs.filter(job => qs.has(job.questionId) && (!only || only.includes(job.id)))
      .map(({ id, questionId }) => ({ id, question: qs.get(questionId), answer: answerById.get(id) })));
  };
  if (command === "export-review") {
    for (const family of new Set(frozen.pages.map(p => p.family))) {
      await save(`blind-${family}`, frozen.pages.filter(p => p.family === family).map(page => ({
        url: page.url,
        items: packet(page).map(({ id, question, answer }) => ({ id, questionId: question?.id, question: question?.question,
          category: question?.category, required: question?.required, quotes: question?.quotes, answer })),
      })));
    }
    return;
  }

  if (command === "judge-a" || command === "judge-b") {
    const model = command === "judge-a" ? evaluationModels.judgeA : evaluationModels.judgeB;
    const reviews = await mapConcurrent(frozen.pages, 8, async page => {
      const cases = packet(page);
      const name = `${command}-${page.questions[0].id}`;
      const expectedIds = cases.map(c => c.id);
      try {
        const saved = await read<Review>(name);
        if (!sameIds(expectedIds, saved.grades.map(g => g.id))
          || saved.rubricFlags.some(f => !page.questions.some(q => q.id === f.questionId))) {
          throw new Error(`Invalid saved review: ${page.url}`);
        }
        return saved;
      } catch (error) {
        if (!(error instanceof Error && "code" in error && error.code === "ENOENT")) throw error;
      }

      const basePrompt = `${instructions}\n\nFrozen source (${page.url}):\n${page.source}\n\nBlinded answers:\n${JSON.stringify(cases)}`;
      let validationIssue = "";
      for (let attempt = 0; attempt < 3; attempt++) {
        const reply = await retryModel(model, basePrompt + validationIssue, z.toJSONSchema(reviewSchema));
        const result = reviewSchema.parse(reply.result);
        const invalidIds = result.rubricFlags.filter(f => !page.questions.some(q => q.id === f.questionId));
        if (sameIds(expectedIds, result.grades.map(g => g.id)) && invalidIds.length === 0) {
          const review = { model: reply.model, ...result };
          await save(name, review);
          return review;
        }
        validationIssue = `\n\nYour previous response was rejected: every answer ID must appear exactly once, and each rubricFlag.questionId must be one of ${page.questions.map(q => q.id).join(", ")}. Correct the response.`;
      }
      throw new Error(`Invalid review after three attempts: ${page.url}`);
    });
    const models = [...new Set(reviews.map(r => r.model))];
    if (models.length !== 1) throw new Error("Judge model changed during run");
    await save(command, { model: models[0], grades: reviews.flatMap(r => r.grades),
      rubricFlags: reviews.flatMap(r => r.rubricFlags) } satisfies Review);
    return;
  }

  const reviews = await Promise.all([read<Review>("judge-a"), read<Review>("judge-b")]);
  if (reviews[0].model === reviews[1].model || reviews.some(r => !sameIds(ids, r.grades.map(g => g.id)))) {
    throw new Error("Two distinct complete AI reviews required");
  }
  const first = new Map(reviews[0].grades.map(g => [g.id, g]));
  const second = new Map(reviews[1].grades.map(g => [g.id, g]));
  const disagreements = prepared.jobs.filter(job => first.get(job.id)?.outcome !== second.get(job.id)?.outcome);
  const flags = reviews.flatMap(r => r.rubricFlags);
  const disputedIds = new Set(disagreements.map(job => job.questionId).concat(flags.map(f => f.questionId)));
  const adjudicateIds = prepared.jobs.filter(job => disputedIds.has(job.questionId)).map(job => job.id);
  if (command === "export-disputes") {
    const groups = frozen.pages.flatMap((page, index) => {
      const cases = packet(page, adjudicateIds);
      if (!cases.length) return [];
      const pageFlags = flags.filter(f => page.questions.some(q => q.id === f.questionId));
      return [{ family: page.family, url: page.url, sourceFile: `${dir}/source-${index + 1}.json`, flags: pageFlags, cases }];
    });
    await save("blind-disputes", { disagreements: disagreements.length, groups });
    console.log(`Exported ${disputedIds.size} questions covering ${disagreements.length} grade disagreements.`);
    return;
  }
  if (command === "adjudicate") {
    const adj = await mapConcurrent(frozen.pages.filter(p => p.questions.some(q => disputedIds.has(q.id))), 6, async page => {
      const cases = packet(page, adjudicateIds);
      const pageFlags = flags.filter(f => page.questions.some(q => q.id === f.questionId));
      const reply = await retryModel(evaluationModels.adjudicator,
        `${instructions}\n\nIndependently regrade these cases; list truly invalid question rubrics under 'invalid'. Reviewer flags (possibly mistaken): ${JSON.stringify(pageFlags)}\n\nFrozen source (${page.url}):\n${page.source}\n\nBlinded answers:\n${JSON.stringify(cases)}`,
        z.toJSONSchema(adjudicationSchema));
      const result = adjudicationSchema.parse(reply.result);
      if (!sameIds(cases.map(c => c.id), result.grades.map(g => g.id))
        || result.invalid.some(f => !cases.some(c => c.question?.id === f.questionId))) throw new Error(`Invalid adjudication: ${page.url}`);
      return { model: reply.model, ...result };
    });
    await save("adjudication", { models: [...new Set(adj.map(r => r.model))],
      grades: adj.flatMap(r => r.grades), invalid: adj.flatMap(r => r.invalid) } satisfies Adjudication);
    return;
  }

  const adjudication = adjudicationSchema.extend({ models: z.array(z.string()) }).parse(await read("adjudication"));
  if (!sameIds(adjudicateIds, adjudication.grades.map(g => g.id))) throw new Error("Missing adjudication");
  const final = new Map([...first, ...adjudication.grades.map(g => [g.id, g] as const)]);
  const minValid = Number(process.env.HOLDOUT_GATE_MIN_VALID ?? 100);
  const minFamily = Number(process.env.HOLDOUT_GATE_MIN_FAMILY ?? 20);
  const scoredAnswer = (q: typeof questions[number], arm: Arm) => {
    const cases = prepared.jobs.filter(job => job.questionId === q.id);
    const job = cases.find(c => c.arm === arm);
    const result = job && final.get(job.id);
    if (!job || !result) throw new Error(`Missing outcome for ${q.id} ${arm}`);
    let retainedQuotes: number | null = null;
    if (arm !== "no-doc" && q.quotes.length) {
      const boundary = job.prompt.indexOf(contextBoundary);
      if (boundary < 0) throw new Error(`Missing documentation boundary: ${q.id}`);
      const documentation = job.prompt.slice(boundary + contextBoundary.length);
      const rendered = sourceText(marked.parse(documentation, { async: false }));
      retainedQuotes = q.quotes.filter(quote => containsQuote(rendered, quote)).length;
    }
    return { ...result, input: countTokens(job.prompt), output: countTokens(answerById.get(job.id)!), retainedQuotes };
  };
  const validQuestion = (id: string) => !adjudication.invalid.some(x => x.questionId === id);
  if (prepared.pairedCosts) {
    const costs = new Map(prepared.pairedCosts.map(c => [c.id, c]));
    const rows = questions.map(q => {
      const cost = costs.get(q.id);
      if (!cost) throw new Error(`Missing paired cost for ${q.id}`);
      const full = scoredAnswer(q, "full");
      return { id: q.id, question: q.question, family: q.family, category: q.category,
        valid: validQuestion(q.id), cost, quoteCount: q.quotes.length, full,
        adaptive: cost.sharedPrompt ? full : scoredAnswer(q, "adaptive") };
    });
    const summarize = (r: typeof rows) => {
      const valid = r.filter(row => row.valid);
      const fullTokens = r.reduce((sum, row) => sum + row.cost.full, 0);
      const adaptiveTokens = r.reduce((sum, row) => sum + row.cost.adaptive, 0);
      return {
        questions: r.length, valid: valid.length,
        fullCorrect: valid.filter(row => row.full.outcome === "correct").length,
        adaptiveCorrect: valid.filter(row => row.adaptive.outcome === "correct").length,
        pairedLosses: valid.filter(row => row.full.outcome === "correct" && row.adaptive.outcome !== "correct").length,
        pairedGains: valid.filter(row => row.full.outcome !== "correct" && row.adaptive.outcome === "correct").length,
        fullTokens, adaptiveTokens, savings: 1 - adaptiveTokens / fullTokens,
        sharedPrompts: r.filter(row => row.cost.sharedPrompt).length,
      };
    };
    const overall = summarize(rows);
    const families = Object.fromEntries([...new Set(rows.map(r => r.family))].map(f => [f, summarize(rows.filter(r => r.family === f))]));
    const categories = Object.fromEntries([...new Set(rows.map(r => r.category))].map(c => [c, summarize(rows.filter(r => r.category === c))]));
    const gates = {
      sampleSize: overall.valid >= minValid && Object.values(families).every(f => f.valid >= minFamily),
      familyAccuracy: Object.values(families).every(f => f.adaptiveCorrect / f.questions >= 0.9),
      overallAccuracy: overall.adaptiveCorrect / overall.questions >= 0.95,
      accuracyLoss: overall.fullCorrect - overall.adaptiveCorrect <= overall.questions * 0.05,
      savings: overall.savings >= 0.3,
    };
    // Primary gate (decision D9): questions the full page answered and the adaptive read did not, which does not
    // depend on how strong the answer model is. Invalid rubrics stay in the denominator of neither arm.
    const maxLossRate = Number(process.env.HOLDOUT_MAX_LOSS_RATE ?? 0.03);
    const primaryGates = {
      sampleSize: gates.sampleSize,
      pairedLossRate: overall.pairedLosses <= overall.valid * maxLossRate,
      savings: gates.savings,
    };
    const summary = { hash, adaptiveTool: prepared.adaptiveTool, generator: answers[0]?.model, reviewers: reviews.map(r => r.model),
      adjudicators: adjudication.models, disagreements: disagreements.length, judgeAgreement: 1 - disagreements.length / ids.length,
      invalid: adjudication.invalid, rubricFlags: flags, overall, families, categories, gates,
      adaptiveGate: Object.values(gates).every(Boolean), primaryGates, primaryGate: Object.values(primaryGates).every(Boolean),
      maxLossRate, gateMinimums: { valid: minValid, family: minFamily } };
    await save("results", { ...summary, rows });
    console.log(JSON.stringify(summary, null, 2));
    return;
  }
  const costsById = new Map(prepared.costs.map(c => [c.id, c]));
  const rows = questions.map(q => {
    const cost = costsById.get(q.id);
    if (!cost) throw new Error(`Missing cost for ${q.id}`);
    const byArm = (arm: Arm) => scoredAnswer(q, arm);
    return { question: q.question, family: q.family, category: q.category,
      valid: validQuestion(q.id), cost, quoteCount: q.quotes.length,
      full: byArm("full"), optimized: byArm("one-step"), noDoc: byArm("no-doc"),
      ...(cost.automatic ? { automatic: byArm(cost.automatic.route === "full" ? "full" : "one-step") } : {}),
      ...(prepared.summaryBodyTest && q.category === "summary" ? { summaryBody: byArm("summary-body") } : {}),
      adaptive: cost.adaptiveRoute === undefined ? undefined
        : { route: cost.adaptiveRoute, ...byArm(cost.adaptiveRoute === "full" ? "full"
          : cost.adaptiveRoute === "body" ? "summary-body" : "one-step") } };
  });
  const summarize = (r: typeof rows) => ({
    questions: r.length, valid: r.filter(x => x.valid).length,
    fullCorrect: r.filter(x => x.valid && x.full.outcome === "correct").length,
    optimizedCorrect: r.filter(x => x.valid && x.optimized.outcome === "correct").length,
    noDocCorrect: r.filter(x => x.valid && x.noDoc.outcome === "correct").length,
    adaptiveCorrect: r.filter(x => x.valid && x.adaptive?.outcome === "correct").length,
    ...(prepared.summaryBodyTest ? {
      summaryBodyCorrect: r.filter(x => x.valid && x.summaryBody?.outcome === "correct").length,
      summaryBodyQuestions: r.filter(x => x.summaryBody).length,
    } : {}),
    ...(prepared.declaredSummary ? {
      automaticCorrect: r.filter(x => x.valid && x.automatic?.outcome === "correct").length,
      automaticTokens: r.reduce((sum, x) => sum + (x.cost.automatic?.tokens ?? 0), 0),
      adaptiveTokens: r.reduce((sum, x) => sum + (x.cost.adaptive ?? 0), 0),
    } : {}),
    pairedLosses: r.filter(x => x.valid && x.full.outcome === "correct" && x.optimized.outcome !== "correct").length,
    pairedGains: r.filter(x => x.valid && x.full.outcome !== "correct" && x.optimized.outcome === "correct").length,
    fullQuotes: r.filter(x => x.valid && x.quoteCount > 0 && x.full.retainedQuotes === x.quoteCount).length,
    selectedQuotes: r.filter(x => x.valid && x.quoteCount > 0 && x.optimized.retainedQuotes === x.quoteCount).length,
  });
  const overall = summarize(rows);
  const families = Object.fromEntries([...new Set(rows.map(r => r.family))].map(f => [f, summarize(rows.filter(r => r.family === f))]));
  const categories = Object.fromEntries([...new Set(rows.map(r => r.category))].map(c => [c, summarize(rows.filter(r => r.category === c))]));
  const costTotals = (items: typeof rows) => items.reduce((acc, r) => ({
    full: acc.full + r.cost.full, old: acc.old + r.cost.old, optimized: acc.optimized + r.cost.optimized,
    adaptive: acc.adaptive + (r.cost.adaptive ?? 0),
    oldCostlier: acc.oldCostlier + Number(r.cost.old > r.cost.full),
    optimizedCostlier: acc.optimizedCostlier + Number(r.cost.optimized > r.cost.full),
    adaptiveCostlier: acc.adaptiveCostlier + Number((r.cost.adaptive ?? 0) > r.cost.full),
    adaptiveFullRoutes: acc.adaptiveFullRoutes + Number(r.cost.adaptiveRoute === "full"),
  }), { full: 0, old: 0, optimized: 0, adaptive: 0, oldCostlier: 0, optimizedCostlier: 0, adaptiveCostlier: 0, adaptiveFullRoutes: 0 });
  const totals = costTotals(rows);
  const answerableRows = rows.filter(r => r.category !== "not-in-source");
  const answerableTotals = costTotals(answerableRows);
  const savings = 1 - totals.optimized / totals.full;
  // An invalid rubric is left in the original denominator so it cannot make the gate easier to pass.
  // Smaller targeted sets (for example HOLDOUT_QUESTION_SET=intent) declare their own minimum sizes up front.
  const gate = overall.valid >= minValid && Object.values(families).every(f => f.valid >= minFamily && f.optimizedCorrect / f.questions >= 0.9)
    && overall.optimizedCorrect / overall.questions >= 0.95
    && overall.fullCorrect - overall.optimizedCorrect <= overall.questions * 0.05 && savings >= 0.3;
  const summary = { hash, adaptiveTool: prepared.adaptiveTool, declaredSummary: prepared.declaredSummary,
    generator: answers[0]?.model, reviewers: reviews.map(r => r.model), adjudicators: adjudication.models,
    disagreements: disagreements.length, judgeAgreement: 1 - disagreements.length / ids.length,
    rubricFlags: flags, invalid: adjudication.invalid, overall, families, categories, totals, savings,
    answerable: { ...summarize(answerableRows), totals: answerableTotals,
      savings: 1 - answerableTotals.optimized / answerableTotals.full },
    gate, gateMinimums: { valid: minValid, family: minFamily },
    adaptiveGate: rows.every(r => r.adaptive) ? overall.valid >= minValid
      && Object.values(families).every(f => f.valid >= minFamily && f.adaptiveCorrect / f.questions >= 0.9)
      && overall.adaptiveCorrect / overall.questions >= 0.95
      && overall.fullCorrect - overall.adaptiveCorrect <= overall.questions * 0.05
      && 1 - totals.adaptive / totals.full >= 0.3 : null };
  await save("results", { ...summary, rows });
  console.log(JSON.stringify(summary, null, 2));
}

const [, , command, dir, option] = process.argv;
if (!dir || !["prepare", "answers", "export-review", "judge-a", "judge-b", "export-disputes", "adjudicate", "score"].includes(command)
  || (option !== undefined && (command !== "prepare"
    || !["--mcp-adaptive", "--mcp-declared-summary", "--mcp-summary-body", "--mcp-paired"].includes(option)))) {
  console.error("Usage: evaluate-answer-holdout <prepare|answers|export-review|judge-a|judge-b|export-disputes|adjudicate|score> <run-dir> [--mcp-adaptive|--mcp-declared-summary|--mcp-summary-body|--mcp-paired (prepare only)]");
  process.exitCode = 1;
} else {
  main(command, dir, option).catch(error => { console.error(error); process.exitCode = 1; });
}
