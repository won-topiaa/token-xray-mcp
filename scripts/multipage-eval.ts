/**
 * Multi-page compound-question eval: answers split across 2–3 public docs pages (multipage-cases.json).
 *
 *   npx tsx scripts/multipage-eval.ts freeze   # fetch every candidate page once into tmp/multipage-v1/pages
 *   npx tsx scripts/multipage-eval.ts run      # offline: read_pages with maxPages 1 and 3, write multipage-eval-results.json
 *
 * For each case and mode it records which answer facts the delivered text contains (per aspect), whether
 * coverage flags the aspects whose facts are missing, the pages read, and tokens against reading every
 * candidate page in full. Facts are regular expressions copied from the pages; no model is involved.
 * Raw pages stay under tmp/ (third-party content is not committed).
 */
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { analyzeFetched, fetchHtml, type FetchResult } from "../src/core/analyzer.js";
import { queryAspects } from "../src/core/coverage.js";
import { readPagesResult } from "../src/mcp/server.js";

type Case = { id: string; question: string; candidates: string[]; facts: Record<string, string | null> };
const { cases } = JSON.parse(readFileSync("multipage-cases.json", "utf8")) as { cases: Case[] };
const dir = "tmp/multipage-v1/pages";
const fileFor = (url: string) => `${dir}/${createHash("sha256").update(url).digest("hex").slice(0, 16)}.json`;
const command = process.argv[2];

if (command === "freeze") {
  process.env.TOKEN_XRAY_PUBLIC_ONLY = "1";
  mkdirSync(dir, { recursive: true });
  for (const url of new Set(cases.flatMap(c => c.candidates))) {
    if (existsSync(fileFor(url))) continue;
    try {
      writeFileSync(fileFor(url), JSON.stringify({ url, fetchedAt: new Date().toISOString(), fetched: await fetchHtml(url, 20_000) }));
      console.log("saved", url);
    } catch (error) {
      console.log("FAILED", url, error instanceof Error ? error.message : String(error));
    }
  }
} else if (command === "run") {
  type Mode = { found: Record<string, boolean | null>; factsFound: number; pagesRead: number; urlsRead: string[];
    stoppedReason: string; uncoveredAspects: string[]; missingFlagged: string[]; missingNotFlagged: string[];
    falseFlags: string[]; totalTokens: number };
  const rows: { id: string; question: string; askedAspects: string[]; factAspects: string[]; factsStated: number;
    factsInCandidates: Record<string, boolean | null>; candidates: number; allFullTokens: number; maxPages1: Mode; maxPages3: Mode }[] = [];
  const blocked: string[] = [];
  for (const c of cases) {
    const reports = c.candidates.flatMap(url => {
      if (!existsSync(fileFor(url))) { blocked.push(url); return []; }
      return [analyzeFetched((JSON.parse(readFileSync(fileFor(url), "utf8")) as { fetched: FetchResult }).fetched)];
    });
    const allFullTokens = reports.reduce((n, r) => n + r.markdownTokens, 0);
    const allFullText = reports.map(r => r.markdown).join("\n");
    const factIn = (text: string) => Object.fromEntries(Object.entries(c.facts)
      .map(([aspect, fact]) => [aspect, fact === null ? null : new RegExp(fact, "i").test(text)]));
    const run = (maxPages: number): Mode => {
      const result = readPagesResult(reports, { query: c.question, maxPages });
      const text = result.content.slice(0, -1).map(block => block.text).join("\n");
      const receipt = JSON.parse(result.content.at(-1)!.text);
      const found = factIn(text);
      const uncovered: string[] = receipt.coverage?.uncoveredAspects ?? [];
      const missing = Object.keys(found).filter(aspect => found[aspect] !== true);
      return {
        found,
        factsFound: Object.values(found).filter(v => v === true).length,
        pagesRead: receipt.pagesRead,
        urlsRead: receipt.pages.map((p: { url: string }) => p.url),
        stoppedReason: receipt.stoppedReason,
        uncoveredAspects: uncovered,
        missingFlagged: missing.filter(aspect => uncovered.includes(aspect)),
        missingNotFlagged: missing.filter(aspect => !uncovered.includes(aspect)),
        falseFlags: uncovered.filter(aspect => found[aspect] === true),
        totalTokens: receipt.totalTokens,
      };
    };
    rows.push({ id: c.id, question: c.question, askedAspects: queryAspects(c.question), factAspects: Object.keys(c.facts),
      factsStated: Object.values(c.facts).filter(f => f !== null).length, factsInCandidates: factIn(allFullText),
      candidates: reports.length, allFullTokens, maxPages1: run(1), maxPages3: run(3) });
  }
  const sum = (key: "maxPages1" | "maxPages3", pick: (m: Mode) => number) => rows.reduce((n, r) => n + pick(r[key]), 0);
  const stated = rows.reduce((n, r) => n + r.factsStated, 0);
  const summary = {
    cases: rows.length,
    factsStated: stated,
    factsInCandidates: rows.reduce((n, r) => n + Object.values(r.factsInCandidates).filter(v => v === true).length, 0),
    maxPages1: { factsFound: sum("maxPages1", m => m.factsFound), pagesRead: sum("maxPages1", m => m.pagesRead), totalTokens: sum("maxPages1", m => m.totalTokens) },
    maxPages3: { factsFound: sum("maxPages3", m => m.factsFound), pagesRead: sum("maxPages3", m => m.pagesRead), totalTokens: sum("maxPages3", m => m.totalTokens) },
    allFullTokens: rows.reduce((n, r) => n + r.allFullTokens, 0),
    top1MissingFlagged: sum("maxPages1", m => m.missingFlagged.length),
    top1Missing: sum("maxPages1", m => m.missingFlagged.length + m.missingNotFlagged.length),
    stillMissingAfter3: sum("maxPages3", m => m.missingFlagged.length + m.missingNotFlagged.length),
    stillMissingFlaggedAfter3: sum("maxPages3", m => m.missingFlagged.length),
    falseFlags: { maxPages1: sum("maxPages1", m => m.falseFlags.length), maxPages3: sum("maxPages3", m => m.falseFlags.length) },
    blocked,
  };
  writeFileSync("multipage-eval-results.json", `${JSON.stringify({ frozen: "tmp/multipage-v1/pages", summary, rows }, null, 2)}\n`);
  const mark = (v: boolean | null) => v === null ? "–" : v ? "✓" : "✗";
  console.log("| case | asked | top-1 facts | top-1 flags missing | maxPages=3 facts | pages | tokens (3) | all 3 full |");
  console.log("|---|---|---|---|---|---|---|---|");
  for (const r of rows) {
    const one = r.maxPages1;
    const three = r.maxPages3;
    const facts = (found: Record<string, boolean | null>) => Object.entries(found).map(([a, v]) => `${a} ${mark(v)}`).join(", ");
    console.log(`| ${r.id} | ${r.askedAspects.join("+")} | ${facts(one.found)} | ${one.missingFlagged.length}/${one.missingFlagged.length + one.missingNotFlagged.length} | ${facts(three.found)} | ${three.pagesRead} (${three.stoppedReason}) | ${three.totalTokens} | ${r.allFullTokens} |`);
  }
  console.log(JSON.stringify(summary, null, 2));
} else {
  console.error("usage: multipage-eval.ts freeze | run");
  process.exit(1);
}
