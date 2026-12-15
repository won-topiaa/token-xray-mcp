# Roadmap — 4 weeks to submission

**Deadline: 2027-01-16 16:59 KST.** Plan written 2026-12-15, for a one-person build (solo dev + AI coding agents).

Each week has one **shippable artifact** and one **number** attached to it. If a week ends without the number, the following week starts by fixing that instead of adding features.

---

## Week 1 · 2026-12-16 (Wed) → 12-22 (Tue) — Engine & benchmark

**Artifact:** working `npx token-xray-mcp` + `benchmark-results.json`.
**Number:** section-level extraction vs full Markdown, tokens saved at equal answer retention.

| Task | Done when |
|---|---|
| `src/core/analyzer.ts` — fetch/normalize, 4-bucket decomposition, Defuddle→Markdown, section splitting, stable IDs | `xray()` returns buckets that sum to `rawTokens` on all sample pages; section IDs stable across two runs of the same snapshot |
| `src/mcp/server.ts` — `inspect_outline` / `read_sections` on `@modelcontextprotocol/sdk` | a Claude Code session can be pointed at the stdio server, call both tools, and print a receipt |
| `scripts/benchmark.ts` — 30–50 real URLs, four families | `benchmark-results.json` + a Markdown summary table committed |
| Retention ground truth | 10–15 hand-labeled pages with a "the answer is in §X" annotation; `bodyRetention` computed against them |
| Unit tests | analyzer rules tested against saved HTML fixtures (no network in CI) |

**Exit criteria:** `README.md` §6 table filled with **measured** numbers (replacing the cited ones), and no URL in the sample set where two-step loses the answer section.

**Risks:** ad/recommendation heuristics over- or under-classify on e-commerce pages → keep rules in one config file (`config/buckets.ts`) and tune against fixtures, not live sites.

---

## Week 2 · 2026-12-23 (Wed) → 12-29 (Tue) — Amplify web app, deployed

**Artifact:** public Amplify URL, no login, X-Ray simulator live.
**Number:** page-load-to-chart time on the sample set (< 2 s target) and $0 running cost.

| Task | Done when |
|---|---|
| Install the **AWS Agent Toolkit `amplify` skill** in Claude Code and use it for scaffold + deploy | app created and deployed through the skill; session log saved to `docs/evidence/` **redacted** |
| X-Ray simulator UI — URL/sample input, 4-bucket chart, raw vs full-Markdown vs 2-step bars, $ saved, "copy MCP config" | works for all 4 sample families; no console errors; readable on a phone |
| Sample set bundled client-side | samples work with zero server calls |
| One server function for arbitrary URLs, SSRF-guarded, rate-limited | private-range/redirect abuse blocked in tests |
| Remote MCP endpoint (`/mcp`) on the same deployment | an agent can call `inspect_outline` against the deployed URL |
| Free-tier check | billing dashboard shows $0 for the week's usage |

**Exit criteria:** judge-style test — open the URL in a private window, use only the sample buttons, understand the product without reading any docs.

**Risks:** CORS + browser fetch limits for arbitrary URLs (handled by the function path); Amplify free-tier limits during judging (static + one function stays well inside).

---

## Week 3 · 2026-12-30 (Wed) → 01-05 (Mon) — Real integration & cumulative savings

**Artifact:** a real Claude Code / Cursor session using the remote MCP endpoint, with the dashboard counting it.
**Number:** cumulative tokens & dollars saved across the integration tests.

| Task | Done when |
|---|---|
| Remote MCP used in Claude Code and Cursor for genuine tasks (docs lookup, product comparison, filing review) | receipts appear in the dashboard; screenshots captured for the article |
| Dashboard `/dashboard` — aggregate daily counters only (no URLs, no content) | numbers reconcile with the receipts it recorded |
| One-click MCP config for both clients | a fresh machine can connect from the README alone |
| Error/edge pass: paywall, SPA, huge page, non-200 | each shows `partial`/error honestly, none returns empty content as success |

**Exit criteria:** "install → save tokens" demonstrated end to end, with the dashboard as the proof.

**Risks:** remote MCP auth (decide between anonymous + rate limit vs. a static token; anonymous is simpler and matches "no login to try").

---

## Week 4 · 01-06 (Tue) → 01-15 (Fri) — Story, evidence, submission

**Artifact:** submitted entry (and a buffer day before the deadline).
**Number:** benchmark table + cumulative savings both present in the article.

| Task | Done when |
|---|---|
| Demo video < 3 min | problem → X-Ray of one heavy page → 2-step read in an agent → receipt → dashboard; real screen, no slides-only |
| 500+ word English Builder Center article | problem, aha moment, lessons, **running cost** (§ required), honest limits section |
| Benchmark table + screenshots committed | reviewer can reproduce from the repo |
| `amplify` skill evidence redacted and committed | no key/account ID/token in git history (check with a secret scan) |
| Submit early (target 01-12), keep 01-13→01-15 for the feedback revision window | submission confirmed; response to organizer feedback logged |

**Exit criteria:** entry submitted with a live URL, public repo, video, article, one category tag.

---

## Submission checklist (competition requirements)

- [ ] Built with the AWS Agent Toolkit **`amplify` skill**, evidence committed (redacted)
- [ ] **Amplify free-tier public URL**, reachable without login, kept up for the judging period
- [ ] **New, previously unpublished** project
- [ ] **Public GitHub repo** with a README a stranger can run
- [ ] **Demo video < 3 min**
- [ ] **500+ word English article** incl. running cost
- [ ] One category tag — `#commercial-potential` (primary) or `#workplace-efficiency`
- [ ] No secrets, API keys, account IDs, or personal data in the repo or its history

## Judging criteria → where they are earned

| Criterion (25 % each) | Where it is won |
|---|---|
| Technical innovation & originality | Outline-first section selection + receipts; X-Ray as an itemized token bill |
| Craft & execution | One-command run, deployed URL that never dies, tested edge cases, README with real numbers |
| Usefulness & impact | Named user (agent developer / analyst) + measured tokens & dollars per task |
| Creativity & storytelling | The X-Ray chart as the hook; the receipt as the payoff; an honest limits section |
