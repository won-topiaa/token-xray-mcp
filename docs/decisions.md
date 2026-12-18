# Decisions

Short records of what was decided, when, and why. Append-only; if a decision is reversed, add a new entry that points at the old one.

---

### D1 · Entry direction: token waste in AI web reading (2026-12-15)
Out of two candidate directions for AWS Amplify Your Ideas — (1) token optimization for AI web research, (2) Amazon shopping pain points — direction 1 was chosen, with an Amazon-style product page kept as the flagship demo sample (the page family where noise and ads are most extreme, so direction 2's pain shows up as a case study rather than a second product).
**Why:** measurable, technical, demoable without accounts, and it maps to a real daily cost for developers, which fits `#commercial-potential`.

### D2 · Product form A, not B (2026-12-15)
- **A (chosen) · Token X-Ray & Compressor** — one URL in; where tokens burned, before/after comparison, section-level extraction.
- **B (rejected) · Search Budget Router** — a query in; picks pages/paragraphs within a token budget.
**Why A:** no LLM/search API in the request path ⇒ server cost $0, no reliance on third-party crawl quotas, and a demo cannot fail because a search provider blocks it. The "agent wandering across 5 pages" story from B is kept as an in-page simulation instead, at zero cost.

### D3 · Ship as MCP, integrated into existing agents (2026-12-15)
Not a standalone chatbot. The user attaches the server to Claude Code / Cursor once and every web read afterwards is cheap.
**Why:** the cost problem belongs to the agent's context window; the fix has to sit where the agent reads pages, not in another chat UI.

### D4 · Two-step protocol: outline first, sections on demand (2026-12-15)
`inspect_outline` (~150 tokens) → `read_sections(ids)` + `receipt`.
**Why:** every existing converter decides how much of the page to send; here the agent decides, with a priced table of contents. Receipts turn the savings into something inspectable — by the agent, the dashboard, and a judge.

### D5 · The competition centre of gravity is the Amplify web app (2026-12-15)
A local `npx` MCP alone would under-use the platform. The deployed Amplify app (no-login X-Ray simulator + remote MCP endpoint + aggregate savings dashboard) is the main product surface; the local package is the developer path.
**Why:** competition rules require a live free-tier URL and evidence that the `amplify` skill was used; also removes "install first" from the judge's path.

### D6 · Public repository, no secrets, docs first (2026-12-15)
Public repo on `won-topiaa` because judges must see the code. No API keys, account IDs or personal data — including inside the `amplify` skill session log, which is redacted before commit.
**Why:** required by the rules; a secret in a public repo's history cannot be un-published.

### D7 · No LLM calls in v1 (2026-12-15)
Section selection is structural (headings, tables, buckets), not model-ranked.
**Why:** reproducibility and $0 running cost. An LLM-ranked "section picker" would make every published number dependent on a model version.

### D8 · Honesty rules for numbers (2026-12-15)
Public benchmark figures are cited as citations. Our own claims wait for `benchmark-results.json`, and every savings claim ships with a `bodyRetention` number next to it. Pages we cannot handle (SPAs, paywalls) are flagged `partial`, never silently returned as clean successes.
**Why:** the judging criterion most likely to be probed is "how is this different from Jina/Readability?" — the answer has to survive a skeptical check.

### D9 · Target fact lookups in developer documentation (2026-12-18)
Seven blind paired holdouts (v19–v25, 1,259 questions on 210 unseen pages) passed the strict gate three times and failed four times. 19 of the 43 paired losses were "what is the Nth section heading?" questions, where the server counts headings itself and sidebars, widgets and split sections throw the count off; full Markdown answered those 95.7% vs 87.1%. Encyclopedias and public-service explainers produced 24 of the 43 losses. Fact lookups in developer documentation (API docs, guides, engineering posts, help centers) were 96.4% vs 97.9% for full Markdown at 55.8% fewer tokens.
**Decision:** position the MCP for developers and coding agents reading documentation, and measure it mainly on fact lookups there by paired loss rate, which does not depend on the answer model. Summaries and "Nth item" questions keep routing to the full page. Section-position answers stay supported but become conservative (D10).
**Why:** developers pay for their agents' context, and coding agents look up the same kind of facts in docs many times a session, so the saving repeats. It is also where the data says selective reading is safe.

### D10 · Section-position reads show their count and send the neighbours (2026-12-18)
The adaptive read used to send one section with "Selected: section N of M". When the count differed from the reader's (a widget heading, a contents block, a split section), the answer repeated a confident wrong position. The outline now lists uncounted headings as "(not counted: …)", and the payload adds the section a no-exclusion count would pick and the sections either side of the pick.
**Why:** full Markdown answered these questions 95.7% vs 87.1% for the adaptive read over v19–v25, and the reader of a full page counts the headings itself. Showing the count's basis and the likely alternatives keeps most of the saving (74% vs 89% on those questions) without asserting a number the reader cannot check. Measured by v26 under the primary paired-loss gate fixed in D9.

### D11 · Section-position questions read the full page; D10 reversed (2026-12-18)
V26 (192 developer-documentation questions) measured D10: section-position questions fell to 19/32 adaptive vs 31/32 full, mostly because the answer model read the appended neighbouring sections as page order or repeated the outline's numbering. Fact questions were 158/160 vs 159/160 at 42.3% fewer tokens.
**Decision:** revert D10; `read_adaptive` sends the full page for section-position questions when it fits `maxTokens`. `read_relevant` keeps the outline-and-section answer for callers who choose it.
**Why:** the reader of a full page counts headings itself and was right 95.7% (v19–v25) and 96.9% (v26) of the time. The saving on these questions is not worth the losses, and the product's case rests on fact lookups (D9).

### D12 · Append matching lines from unsent sections; send small subtrees of intro-only headings (2026-12-18)
Most remaining fact losses (15 of 22 over v19–v27) were retrieval misses. Section reads now add up to five best-matching lines from sections not sent (at most ~220 tokens), and an H2 with a short introduction brings its small subtree.
**Why:** the answer is often one sentence in a section whose heading does not match the question, or in a subsection under an intro-only heading. A few lines cost far less than more sections. Offline quote retention rose from 948 to 959 of 976 with none lost, for 7.2% more adaptive tokens; to be confirmed on new pages (v28) under the D9 primary gate.
**Result (v28, 2026-12-18):** 192 questions on 32 new pages: 0 paired losses, 2 gains, 51.9% fewer tokens; fact questions 159/160 vs 157/160 full at 64.7% fewer tokens. D12 stays.

