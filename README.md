# Token X-Ray & 2-Step Section-Selective MCP

**A documentation-reading MCP for developers and coding agents: send only the sections of a docs page that answer the question, and show the token bill.**

An entry for [AWS Amplify Your Ideas](https://builder.aws.com/build/hackathons/f6996585-e410-3e91-911c-cffaf779e7ae/amplify-your-ideas) (deadline **2027-01-16 16:59 KST**).

- Target categories: **`#commercial-potential`** (primary) · **`#workplace-efficiency`**
- One-line pitch: *Coding agents look things up in docs all day ("what is this option's default?", "which exception does this raise?"). Token X-Ray MCP returns the sections of the page that answer the question instead of the whole page, with a receipt on every call.*
- Who it is for: developers who pay for their agent's context, and coding or research agents that read API references, guides, engineering posts and help centers.

**Measured so far (blind paired holdouts v19–v25, 1,259 questions on 210 pages never seen before each run).** On fact lookups in developer documentation (API docs, guides, engineering articles, help centers; 420 questions), `read_adaptive` answered **96.4%** correctly against **97.9%** for the full page, with **55.8% fewer tokens**. Across all six page families, fact lookups (630 questions) were 95.9% vs 97.8% at 66.4% fewer tokens. Whole-page summaries and "Nth item" questions are routed to the full page, so they cost about the same as the full page and do not lose accuracy. "What is the Nth section heading?" questions lost most often when the server picked one section (87.1% vs 95.7% over 209 questions), so `read_adaptive` now sends the full page for them as well (decision D11). On the developer-documentation holdouts v26–v28 (576 questions, 96 new pages), fact questions scored **473/480 adaptive vs 475/480 full**. With the current routing, v27 passed every gate (3 paired losses in 191 questions, 34.4% fewer tokens) and v28 passed with **no paired losses at 51.9% fewer tokens** (fact questions 64.7% fewer). Details and every failed run are in [§6](#6-how-we-will-measure-it).

---

## 1. The problem

When an AI agent reads a web page, almost everything it pays for is not information.

1. **Raw HTML is mostly noise.** Scripts, styles, inline SVG, JSON-LD, navigation, cookie banners, footers and ad/recommendation blocks account for **roughly 85–94 %** of the bytes (and tokens) of a typical commercial or news page. Published open benchmarks put the gap between raw HTML and clean body text at a **median ~8.7×** (up to 100×+ on script-heavy pages), and Lean Reader's open corpus still finds **~29 % fewer tokens than Mozilla Readability** at the median after a minimize pass — i.e. even a "good" extractor leaves money on the table.
2. **Existing Markdown converters dump the whole body anyway.** Jina Reader, Defuddle, Readability/Turndown — they all answer *"what is the article?"* with one blob. An agent that only needs **the price table** or **the compatibility section** still receives every unrelated paragraph, or gets truncated from the front and silently loses the part it needed (which usually sits far down the page: specs, tables, conclusions, disclosures).
3. **Nobody shows the bill.** Developers see a token counter, not a breakdown of *where* the tokens went, so there is no way to tell whether the next optimization is worth building.

The result: agents burn context and money on chrome, and still miss the one paragraph that answers the question.

## 2. The idea

Two pieces that reinforce each other:

### (a) Token X-Ray — an itemized bill for one page
Give it a URL (or paste raw HTML) and it decomposes the page into four buckets with token counts, percentages and estimated cost:

| Bucket | What lands in it |
|---|---|
| `scripts_styles` | `<script>`, `<style>`, inline SVG, JSON-LD and other non-rendered data |
| `chrome_nav` | navigation landmarks, cookie banners, link-dense menus; an `<aside>` alone is not noise |
| `ads_recommendations` | Ad slots, "related posts", "customers also bought", promo blocks |
| `main_content` | The body a human would actually read, converted to Markdown |

The X-Ray is the *hook*: "this product page is 84,000 tokens, and only 4,300 of them are the product you are looking at" is a sentence anyone can check in ten seconds.

### (b) 2-Step Section-Selective MCP — an outline first, sections on demand
Instead of one `fetch(url)` that returns everything, the MCP server exposes two tools:

1. `inspect_outline({url, query?, offset?, maxSections?, snapshotHash?})` → title, raw/full-Markdown counts and `{id, heading, tokenCount}` entries. `totalSections`, `matchedSections` and nullable `nextOffset` distinguish an exhausted search from an incomplete outline. The default aims for ~150 text tokens but always returns at least one match, even for long titles. An explicit `maxSections` overrides the budget. Search accepts a phrase or a question.
2. `read_sections({url, sectionIds, mode, snapshotHash?})` returns only requested sections. Reuse the outline's hash on reads and subsequent pages to avoid silently reading changed IDs. `receipt.deliveredTokens` counts the returned Markdown string or compact JSON **section payload**; savings and estimated dollars use that count and may be negative. MCP `_meta.responseTextTokens` counts the entire serialized read text including the receipt. Neither is the total cost of the exchange. Every read receipt also carries `summary`, one short line such as `Token X-Ray: 5,400 → 1,103 tokens (−80%)` (full page Markdown → sent); the server's MCP instructions ask the agent to end its reply with that line unchanged, so people see what each answer saved without opening the tool output.

Question-aware tools cover cases where a client already has a question or several candidate pages:

3. `read_relevant({url, query, maxSections?, maxTokens?, snapshotHash?})` ranks sections for a question in one call. It detects **ordinal positions** ("the second item in the numbered checklist", "the last step", "the third row", "the fourth top-level section", "마지막 단계") and **whole-page summaries** ("summarize", "main points", "요약"). Positional reads return the matching list, table or section; section-order reads add a one-line outline of the top-level sections and the selected position. Summaries return the whole page when it fits `maxTokens` and otherwise a condensed page that shares the budget across every section.
4. `read_adaptive({url, query, intent?, maxSections?, maxTokens?, minSavedTokens?, snapshotHash?})` chooses full Markdown for position-critical questions. Summary questions return the full main content while omitting bibliography/reference and external-link sections; a query requesting sources retains the whole page. Set `intent: "summary"` when the wording may not be recognized automatically. For other questions it returns full Markdown when the ranked sections would save fewer than `minSavedTokens` (default 1,000), because a small saving is not worth the risk of leaving out the answer. When no section matches the question at all (for example a Korean question about an English page), it sends the page, or a condensed page under a tight `maxTokens`, with reason `no-section-matches-query`, never an empty read. The receipt reports the chosen `strategy`, `reason`, and any omitted section headings.
5. `rank_pages({urls, query})` re-ranks up to ten candidate URLs (for example a search tool's results) by how well each page's best sections cover the question, without returning bodies. Each entry includes `snapshotHash` and its top section IDs for a follow-up `read_adaptive`.

6. `read_pages({urls, query, maxPages?, maxTokensPerPage?, maxSections?})` answers a compound question across up to three pages in one call. It ranks the candidates, reads rank 1 the way `read_adaptive` does, and stops when that page covers every aspect the question asks about. Otherwise it reads the next candidate that covers a missing aspect, up to `maxPages` (default 1, hard cap 3). The receipt adds `pagesRead`, `stoppedReason` (`all-aspects-covered`, `no-aspects-in-question`, `max-pages`, `no-candidate-covers-rest`), `totalTokens` and one entry per page read.

**Coverage signal.** When a question names one of seven aspects (`setup`, `auth`, `limits`, `pricing`, `prerequisites`, `compatibility`, `errors`), every question-aware read adds `coverage: {coveredAspects, uncoveredAspects, partial}` to its receipt. An aspect counts as covered only when a delivered line carries evidence tied to that part of the question: a command or numbered step for setup, a number with a limit word for limits, a price for pricing. Mentioning the word does not count. `partial: true` tells the agent the page did not state the rest, so it can say so or read another page instead of guessing. Questions that name no aspect get no `coverage` field, and coverage never changes which sections are sent.

So the difference from every "URL → Markdown" tool is not a better extractor; it is **how much of the page is returned for the question**. `read_adaptive` makes that choice inside the MCP server, so any MCP client gets the same automatic routing.

```
agent ──▶ inspect_outline(url)  ──▶  ~150 tokens of table of contents
                    │
                    ├─ "I need §3 Pricing and the specs table"
                    ▼
          read_sections(url, ["s3", "tbl-1"])
                    │
                    └─▶  1,900 tokens of content + receipt
                          raw 84,000 → delivered 1,900  (97.7 % saved)
```

### (c) The Amplify web app — proof without installing anything
A no-login **X-Ray simulator** on AWS Amplify: paste a URL or pick a sample (Amazon-style product page, news article, technical doc, regulatory filing) and see raw HTML vs. full Markdown vs. 2-step extraction side by side, in tokens **and** dollars, with a one-click MCP config JSON to copy.

The page analysis runs free rule-based logic and needs no LLM API calls, which keeps the demo's server cost at **$0** and removes the risk of a judge's demo dying on a blocked crawl or an empty quota.

## 3. What this is / is not

- **Is**: a token accounting + selective-reading layer for agents that read developer documentation: coding agents checking an API reference or a migration guide, research agents comparing engineering posts, support agents reading help centers. Other pages work too, but encyclopedias and public-service explainers lost more answers in the holdouts (24 of the 43 paired losses in v19–v25).
- **Is**: self-hostable (`npx`), and usable as a remote MCP endpoint from the Amplify deployment.
- **Is not**: a browser by default. Static HTML is fetched first. With the optional `playwright` peer dependency installed (`npx playwright install chromium --only-shell`), `render: "auto"` (default, or `TOKEN_XRAY_RENDER`) renders only pages that look like JavaScript shells, block pages, or HTTP 401/403/429 responses; `never` and `always` override it. Reports carry `partialReasons` (`truncated`, `login_wall`, `blocked`, `js_required`, `thin_content`) and `access` (`rendered`, `authenticated`, `note`). Without Playwright, such pages stay flagged rather than silently emptied.
- **Is**: able to read your own signed-in pages when you opt in. `TOKEN_XRAY_AUTH_FILE` names a local JSON file keyed by host, for example `{ "example.com": { "headers": { "cookie": "…" }, "storageState": "/abs/state.json" } }`. A key also covers subdomains. Headers go only to that host scope; redirects are followed manually and credentials are dropped when a redirect leaves it. `storageState` is used by the Playwright renderer for login walls.
- **Is not**: an LLM summarizer. No model is in the path; the savings are structural, measurable and reproducible.

## Connect

Once the repository is public, Claude Code can run it straight from GitHub (it builds on install):

```
claude mcp add token-xray -- npx -y github:won-topiaa/token-xray-mcp
```

Claude Desktop, Cursor and other clients take the same command as JSON:

```json
{ "mcpServers": { "token-xray": { "command": "npx", "args": ["-y", "github:won-topiaa/token-xray-mcp"] } } }
```

From a local checkout: `npm install` (builds `dist/`), then `claude mcp add token-xray -- node /abs/path/dist/src/mcp/server.js`.

The hosted server needs nothing installed: `claude mcp add --transport http token-xray https://token-xray.amplify.app/mcp`.

**n8n (MCP Client Tool).** Attach an MCP Client Tool to an AI Agent node, choose HTTP Streamable, set the endpoint to `https://token-xray.amplify.app/mcp` and leave authentication at None. For docs Q&A with questions like "how do I set up X and what are its limits?", give the agent this pattern in its system message:

```
To answer from documentation, pass the candidate URLs (for example from a search tool) to read_pages
with the question and maxPages 3. Answer only from what it returns. If coverage.partial is true,
say which of uncoveredAspects the pages did not state instead of guessing.
```

`read_pages` reads one page when that page covers the question and at most three when it does not, so the agent does not have to loop over `rank_pages` and `read_adaptive` itself.

### Beta sign-ups (owner)

The site (English and Korean, with a short first-visit guide on each page) collects beta sign-ups: an email, an optional note and consent. Each sign-up is one private S3 object keyed by a hash of the address; addresses are never logged. The owner sends each person the start page (`/start`, not linked from the site) by hand:

```
npm run beta                         # who has not been sent the link yet
npm run beta -- --invite             # the same, each with a ready-to-send email (Korean or English)
npm run beta -- --sent a@b.com       # after sending
npm run beta -- --delete a@b.com     # when someone asks to be removed
npm run beta -- --csv                # everyone, as CSV
```

It uses your own AWS login and the `usage_counters` integration's bucket; add `--env preview` for the preview environment.

## 4. Repository layout

```
.
├── README.md
└── docs/
    ├── architecture.md         # 4-bucket decomposition, section splitting, MCP protocol, competitor analysis, Amplify design
    ├── roadmap.md              # 4-week execution plan to submission (2026-12-16 → 2027-01-16)
    ├── stage1-claude-prompt.md # the exact prompt to implement stage 1 in Claude Code
    └── decisions.md            # decisions made so far, with reasons
```

## 5. Status

**Stage 1 prototype.** The strict mixed-holdout gate (95% overall, 90% per family, at most 5% paired loss, 30% savings) passed on v21, v22 and v24 and failed on v19, v20, v23 and v25. Most failures came from "Nth section heading" questions and from encyclopedia and public-explainer pages, so the product now targets fact lookups in developer documentation (decision D9). The original 49-URL benchmark does not establish answer retention or actual MCP response cost. The `npx` entry point was verified on 2026-12-18 from a git install into an empty folder with a fresh npm cache: the package builds itself on install (`prepare`), lists all five tools and answers a `read_adaptive` call. It is not on the npm registry yet, and the repository is still private. Deployment is not yet verified.

## 6. How we will measure it

`scripts/benchmark.ts` samples live URLs from several families. Its original measurements are exploratory:

| Metric | Meaning |
|---|---|
| `rawTokens` | tokens of the raw HTML (`o200k_base`) |
| `fullMarkdownTokens` | tokens after Defuddle/Readability → Turndown |
| `twoStepTokens` | simulated outline and first two sections, capped at the full-Markdown count; **not** actual MCP response tokens |
| `bodyRetention` | selected-section token count divided by extracted-body token count; **not** factual or answer retention |

`npm run benchmark:accuracy` runs a separate, source-checked question probe against the actual MCP tools. It saves `accuracy-probe-results.json` with source hashes, literal evidence-anchor checks, selection, and both tool response text token counts. `npm run benchmark:accuracy -- --jina` also sends the selected public URLs to Jina Reader for a limited comparison. These are small, manually selected samples, not semantic accuracy scores, autonomous-agent tests, or provider billing measurements. Pages may change or block requests.

Targets to beat, in order of importance: **no answer loss** (retention ≥ 0.99 on a hand-labeled sample) before **any** savings claim. Savings quoted without a retention figure are not a result.

`npm run benchmark:docs` evaluates a frozen manifest of 174 publisher-authored Python 3.14 FAQ questions (81 development, 93 held out by page), plus 15 independently phrased questions on six other MDN, AWS and React pages. FAQ retrieval has a substantial advantage: the question is also the heading. The transfer selector receives only the natural question and reads the first two ranked hits, with no answer or reference section ID. The reference is the whole source FAQ answer, or one independently identified **complete** source paragraph/table row, not a few words. Rendered visible text must match contiguously (normalized prose whitespace, exact code hash except one terminal newline, cell boundaries retained). This does not verify link targets, model answer correctness or all surrounding qualifications.

The original splits are now regression cases, not held-out evidence. `npm run benchmark:docs -- --fresh` runs 15 new questions on eight previously unused MDN, React and AWS URLs with the same two-hit selector; definitions were selected from source blocks before this run. The three misses make it unsuitable as a fresh holdout for future tuning. Outputs are saved separately as `docs-eval-regression.json` and `docs-eval-fresh.json`, preserving the first-run `docs-eval-results.json`.

The evaluation replays the same fetched HTML through both systems. It measures each SDK `tools/call` request and response as compact JSON-RPC, plus response text separately, with `o200k_base`; no provider framing, model reasoning, initialization or network timing. Compare round-trip counts with full Readability Markdown **on cases where both preserve the reference**. Every failed, changed or missing reference remains in the denominator. The label manifest is not regenerated on normal runs (`--freeze` refuses to overwrite); hashes identify source snapshots, not a guarantee of live reproducibility.

First locked run ([per-question results](./docs-eval-results.json), implementation `f22726d`):

| Split | MCP complete evidence | Readability complete evidence | Both retained | MCP round trip / direct Markdown on those cases |
|---|---:|---:|---:|---:|
| Development FAQ | 80/81 | 61/81 | 61 | 32,738 / 306,663 |
| Held-out FAQ | 91/93 | 29/93 | 29 | 17,286 / 508,574 |
| New cross-site questions | 14/15 | 10/15 | 10 | 10,108 / 18,865 |

Two held-out FAQ answers missed the complete-evidence criterion (one heading lookup and one incomplete match); the `slice()` transfer question also missed. All four SQS quota rows passed, including the synchronous-client restriction. Three matched development cases used **more** tokens, not fewer. These are aggregate costs, not median user savings, and the 93 FAQ questions come from just two pages. Neither held-out split reached 99%. Once inspected, failed cases are regressions for future work, not a fresh holdout.

After correcting inline code, literal angle brackets and formatted heading handling, the old suite passed 189/189 **as regressions**. The first run on the new 15-question set retained the full reference block in **12/15**; Readability retained 14/15. On 11 questions retained by both, MCP requests and responses totaled 12,604 tokens versus 26,919 for direct Markdown (53.2% less). This is a small, correlated sample, not a claim of overall accuracy. Manual inspection of the three strict-block failures found an explicit equivalent `find()` explanation, an indirect general rule for `some()` on empty arrays, and no explanation of whether `useCallback` invokes the function. These observations are not an independent blinded semantic grading. Further tuning needs a new, separately frozen holdout and real agent-answer evaluation.

`npm run benchmark:strategies` compares three policies on those same 15 questions. It is a **development experiment**, not validation on unseen data. In this fixed ordering, two sections met the manually authored answer-concept checklist on 13/15 questions; four met it on 15/15. A simulated adaptive policy read pairs of additional sections only while that same checklist was unmet, reaching 15/15 with 2.27 sections on average. Its measured MCP round-trip cost was 19,917 tokens, versus 16,647 for fixed-two and 27,193 for fixed-four, compared with 49,669 tokens for full Markdown. These are aggregate costs, not model-answer accuracy or a production adaptive algorithm: the evaluation script sees a human-authored answer rubric and can therefore stop with an oracle unavailable to the MCP client. The fixed-two misses are important; on this question set the extra sections recovered both.

The next 110-question/22-page MDN API-reference set was prevalidated against fetched source paragraphs before scoring, but is now an inspected **development pilot**, not an untouched holdout. It compares question-only retrieval (`npm run benchmark:pilot`):

| Policy | Manually chosen phrase found | Phrase-checklist hit | MCP round-trip tokens | Full Markdown tokens | Savings |
|---|---:|---:|---:|---:|---:|
| Fixed 2 sections | 90/110 | 93/110 | 96,389 | 251,450 | 61.7% |
| Fixed 4 sections | 103/110 | 104/110 | 145,720 | 251,450 | 42.0% |
| Adaptive in pairs | 104/110 | 108/110 | 116,213 | 251,450 | 53.8% |

This is **phrase retrieval, not factual accuracy**. The first phrase-checklist was too permissive to stand in for semantic grading: all 110 full-page extractions passed it, and four adaptive cases cost more than direct Markdown. The full Markdown and assembled sections contain all 110 source cues after rendering, but only 90–104 cues appeared in selected responses. Thirty source cues appeared in multiple blocks. The adaptive policy uses the hand-authored phrase checklist as an oracle, not a deployable stopping signal. Results are saved with source, label, and implementation hashes in `holdout-label-validation.json` and `read-strategy-pilot-results.json`. This pilot does not establish that accepting 90% is safe in any use case. Its question set is consumed and must not be used as a fresh holdout; new evaluation needs an independently frozen set and a stricter, answer-block-scoped rubric.

An additional **post-hoc development diagnostic** checks complete source blocks, not scattered checklist terms. `npm run benchmark:pilot:blocks` freezes hashes and lengths of the shortest source paragraph/list item/definition containing the cue **and** every required term in the same block; `npm run benchmark:pilot:blocks:score` compares that whole visible block contiguously with the delivered Markdown. Results are in `pilot-block-validation.json` and `read-strategy-block-results.json`; the same 22 source-page hashes and the label hash are checked again before scoring. Four of 110 labels had no qualifying single source block and remain in the denominator; 18 had multiple eligible blocks (some are nested elements). Full extracted Markdown and assembled sections retained all 106 qualifying blocks. Fixed-two selected **84/110**, fixed-four **99/110**, and oracle-adaptive **98/110** complete blocks, with the same respective 61.7%, 42.0%, and 53.8% round-trip token savings against *this analyzer's* full Markdown. These are exact-text block-preservation checks on an inspected MDN-only pilot, not semantic answer correctness or independently verified source labels. The four unscorable labels and the block candidates need manual review before any accuracy claim.

A separate **exploratory extraction smoke check**, not an answer benchmark, fetched official [Isaac Sim](https://docs.isaacsim.omniverse.nvidia.com/latest/index.html), [Isaac Lab](https://isaac-sim.github.io/IsaacLab/main/index.html), and [ROS 2 nodes](https://docs.ros.org/en/jazzy/Concepts/Basic/About-Nodes.html) HTML pages. None was flagged partial; the analyzer produced 8, 10, and 3 sections (42,487 → 2,582; 18,755 → 3,356; 16,369 → 719 raw → full-Markdown tokens). Sample simulation/robot-learning/ROS terms survived extraction. That does **not** show that selective section reading preserves instructions or that the documentation suffices for robot operation. Potential low-stakes uses are finding simulation recipes, comparing synthetic-data workflows, and locating ROS integration or API migration guidance; human review and a separate evidence benchmark are required before narrowing the product to this domain. Do not use selective reading alone for robot control, safety limits, deployment decisions, or image/video/CAD/PDF-dependent instructions.

### Cross-site evidence-retention test

`npm run benchmark:cross-site:freeze` freezes a new, manually authored set of **125 questions across 25 official documentation pages and five domains** (MDN, AWS Lambda, React, ROS 2 and Isaac Sim/Isaac Lab) before retrieval evaluation. Each label names a selector and source cue; every one resolved to exactly one source element, and source-page and evidence-block hashes are rechecked before evaluation. No shortest-match inference, answer text or reference section ID is given to the retrieval selector. The source pages are now consumed: this is a measured development evaluation, not a future untouched holdout. Run `npm run benchmark:cross-site -- --final` for the frozen split; results are saved in `cross-site-final-results.json`.

The criterion is **complete source-block retrieval**: the exact normalized visible text of the explicitly labelled paragraph or list item must occur contiguously in the actual `read_sections` Markdown output. The full analyzer Markdown preserved all 125 reference blocks. This tests whether the retrieval layer returned the selected evidence, not whether an LLM generated a factually correct answer, whether the manual question/block labels are independently adjudicated, or whether the selected block contains every fact elsewhere on the page.

The provisional low-stakes documentation-research gate was declared before the run: at least **95% overall** exact-block retention, at least **90% in every domain**, at least **30% aggregate round-trip savings** versus this analyzer's full Markdown, and no budget overrun or MCP read errors. It is a retrieval-evidence gate, not permission to accept 5% factual error or use the system for safety-critical work.

| Policy | Whole blocks preserved | Lowest domain | MCP round-trip tokens | Savings vs full Markdown | Cost more than full Markdown | Gate |
|---|---:|---:|---:|---:|---:|---|
| Top 2 sections | 108/125 (86.4%) | 64% | 176,633 | 67.6% | 22/125 | Fail |
| Top 3 sections | 117/125 (93.6%) | 84% | 238,555 | 56.2% | 28/125 | Fail |
| Top 4 sections | 120/125 (96.0%) | 88% | 286,346 | 47.4% | 39/125 | Fail |
| Top 5 sections | 121/125 (96.8%) | 92% | 333,621 | 38.7% | 48/125 | **Pass, provisional** |
| Top 6 sections | 122/125 (97.6%) | 96% | 375,061 | 31.1% | 57/125 | Pass, provisional |
| Hard 1,000-token section payload | 95/125 (76.0%) | 40% | 190,823 | 65.0% | 29/125 | Fail |
| Hard 2,000-token section payload | 121/125 (96.8%) | 88% | 287,863 | 47.1% | 47/125 | Fail |

The hard-budget mode is enforced by `read_sections(maxTokens)`: it counts the exact returned section payload (including JSON wrapping in JSON mode) and skips sections that would exceed the cap. The cap excludes the outline, request/response envelopes, receipt, provider framing and model reasoning; it is **not** a limit on total exchange tokens. Fixed five/six-section reads also retain the server's 8,000-token payload ceiling. In this sample, top 5 is the best balance that passes the provisional gate; top 6 gains 0.8 percentage points of block retention for 7.6 percentage points less savings. Many individual MCP exchanges still cost more than full Markdown, despite aggregate savings.

Per-domain counts show why aggregate accuracy alone is insufficient:

| Policy | MDN | AWS | React | ROS 2 | Isaac |
|---|---:|---:|---:|---:|---:|
| Top 5 | 25/25 | 24/25 | 23/25 | 25/25 | 24/25 |
| Top 6 | 25/25 | 24/25 | 24/25 | 25/25 | 24/25 |

The prior 110-question MDN pilot's 4 unsupported and 18 ambiguous labels were manually inspected after scoring. That inspection found mismatched cues and at least three misleading "shortest block" choices (the `copyWithin` start/end parameter and `Map.set` key/value); those labels were **not** reused as the scored 125-question references. Rerunning that consumed pilot with the server-enforced caps yielded 100/110 blocks and 32.6% savings at 1,000 payload tokens, and 102/110 blocks and 13.3% savings at 2,000; no payload exceeded its cap, but 26 and 48 exchanges respectively cost more than full Markdown. These are development diagnostics, not an independent holdout; see `read-strategy-budget-results.json`.

For the **110-question MDN pilot only**, the four missing-block and 18 multi-candidate cases were individually reviewed against the original hashed pages after that pilot's results were exposed. The four missing cases are label/rubric mismatches, not demonstrated extraction misses: `pilot-15` uses a different equivalent depth phrase; `pilot-40` uses “fulfills” rather than the rubric's “fulfilled”; `pilot-46` phrases the empty-iterable condition differently; and `pilot-63` gives true/false instead of the rubric's word “boolean”. Of the 18 multiple-candidate cases, `pilot-14` selects a paragraph without the callback argument name, `pilot-27` selects the **end** parameter when the question asks about **start**, and `pilot-56` selects a description of a map **value** when the question asks about a **key**. The other 15 (`2, 7, 12, 17, 26, 28, 29, 32, 33, 41, 42, 44, 64, 90, 99`) had a selected block provisionally relevant to that pilot question; this was not a complete review of all qualifications or of the remaining 88 labels. Consequently the 110-question MDN pilot's block counts are not verified answer-retention rates. Its shortest-candidate heuristic was not used for the 125-question cross-site labels.

The source-page snapshots, questions and selectors are frozen in `cross-site-label-validation.json` and `scripts/cross-site-questions.ts`. All 125 labels resolved uniquely; changed/partial sources cause evaluation to stop rather than silently alter the denominator. The current result has now informed strategy choice, so it is not an independent holdout for future tuning. A stronger next accuracy check still needs blind human grading of complete answers produced from retrieved evidence, followed by a newly frozen set. No semantic correctness rate is claimed.

### Blind paired answer-accuracy pilot

The pilot uses **30 new questions on 15 official MDN, AWS, React, ROS 2 and Isaac Lab pages**. It compares this analyzer's full Markdown with the actual `inspect_outline` → `read_sections` top-five result (8,000-token section payload cap). Both arms get the same question and instructions; only the documentation changes. The HTML snapshots, questions, anchor checks and rubric are fixed before retrieval. Anchor checks only detect missing source phrases; reviewers should check the rubric against the frozen source when the live document has changed.

```bash
mkdir -p tmp
npm run benchmark:answers -- freeze tmp/answer-pilot-v1
npm run benchmark:answers -- prepare tmp/answer-pilot-v1
```

1. Run each item of `prompts.json` in a fresh context with the same model and settings, no browsing or tools. Save `answers.json` as `{ "model": "...", "settings": "...", "answers": [{"id": "...", "answer": "..."}] }`. Use a new directory for a new run; outputs are not overwritten.
2. Run `npm run benchmark:answers -- blind tmp/answer-pilot-v1`. Give only `review.json` to two independent human reviewers, not the prompts or arm mapping. Each supplies `grades-a.json` or `grades-b.json` with `{ "reviewer": "...", "grades": [{"id": "...", "outcome": "correct|partial|incorrect|abstained", "reason": "..."}] }`, using one outcome per answer.
3. Run `npm run benchmark:answers -- disagreements tmp/answer-pilot-v1`. If there are disagreements, give `review-disagreements.json` to a third blinded reviewer and save their decisions in `adjudication.json` using the same grade format. Then run `npm run benchmark:answers -- score tmp/answer-pilot-v1`.

The first preparation measured **64,049 MCP JSON-RPC tokens vs 103,626 full-Markdown tokens (38.2% aggregate savings)**. MCP was more expensive on **8/30** questions. Sonnet 5.5 generated all 60 answers in fresh contexts with tools disabled. Two AI judges (Opus 5.5 and Haiku 5.5), blind to the retrieval arm and to each other's grades, compared the answers against the frozen official sources. Both marked **30/30 correct in each arm**, with no disagreements. One judge flagged the rubric's use of “AWS-managed key” where the frozen source says “a key owned by AWS”; both answers used the source's wording and were graded correct.

This pilot is **AI-graded, not human-validated**. There were only six questions per domain, all answerable; without a no-document arm, factual correctness does not demonstrate that the model needed the supplied evidence. Generation prompt/output text token counts, MCP transport counts, and paired factual grades are reported separately; none are provider billing figures.

The proposed low-stakes gate requires a separate set of **at least 100 questions and 20 per domain**, top-five correctness ≥95% overall and ≥90% per domain, at most a 5 percentage-point accuracy drop vs full Markdown, and ≥30% aggregate MCP transport savings. Partial, incorrect and abstained answers are not counted as correct. The 30-question pilot cannot pass the gate even with perfect scores. The gate is a point-estimate threshold, not a population-wide guarantee or a test of physical robot operation.

### Single-call question reading

Use `read_adaptive({url, query, intent?, maxSections?, maxTokens?, minSavedTokens?})` when the caller already knows its question and wants the server to choose a route. It returns two text blocks: Markdown, then a JSON receipt. Position-critical questions receive full Markdown. Whole-page summaries receive the complete main content, excluding bibliography/reference and external-link sections; if sources are requested, the full page is returned. Pass `intent: "summary"` when whole-page intent is clear but phrased in a way automatic detection may miss. `maxTokens` defaults to an 8,000-token cap for selective reads and is an explicit hard cap when supplied. If that cap blocks a full-page intent, the receipt explains the fallback and sets `fullPageRecommended`. Use `read_relevant` to always request ranked sections, or `inspect_outline` and `read_sections` for headings, pagination, explicit selection, or JSON.

`npm run benchmark:cost -- tmp/answer-pilot-v1` replays the frozen 30-question pilot and measures every request and response. All eight cost inversions were caused by MCP overhead: the Markdown bodies alone never exceeded full Markdown. Two AWS alias questions returned the whole body, so any positive RPC overhead makes them costlier than direct full Markdown. The new path removed the outline round trip, duplicate URL/snapshot arguments, and JSON-within-JSON escaping of the body while returning **identical Markdown on all 30 questions**. Total transport went from **64,049 to 51,120** tokens (20.2% less), or **50.7% less** than the 103,626-token direct Markdown baseline. It reversed two of the eight cost inversions and reduced all eight, but six short AWS questions remained costlier than direct Markdown. If the caller already has full Markdown for a short page, it should reuse it instead of invoking either read path.

### Cost-aware Node client

```sh
npm run build
npm run --silent read -- https://react.dev/learn "What is a React component?"
```

The command writes only the selected Markdown to stdout and the route and token receipt to stderr. Node agents can also call `readAdaptive(url, { query, maxSections?, maxTokens? })` from `token-xray-mcp/client` and send only the returned `markdown` to the model. The same API accepts raw HTML or an existing `XRayReport`; pass a report to reuse its extraction and image settings without fetching again.

The Node client analyzes a URL once, previews `read_relevant` from that snapshot, and compares its JSON-RPC round trip with sending full Markdown directly. With `read_adaptive`, both alternatives use the same MCP call, so the server compares the two response payloads instead. Both routes prefer full Markdown for position-critical and summary intents unless the caller's explicit `maxTokens` cap blocks it.

On the consumed 125-question v8 replay, the client chose full Markdown 42 times and ranked sections 83 times. Reads costlier than full Markdown fell from 42/125 to 0/125, and the total routing-meter count fell from 335,887 to 325,427 tokens. Complete quote retention remained 95/100. This replay measures cost and quote retention, not new model-answer accuracy.

### Expanded answer holdout

`npm run benchmark:answers:holdout:freeze -- tmp/answer-holdout` freezes five questions per page. The author sees frozen source text, never retrieval results. Every answerable item needs verbatim source quotes; the categories are lookup, table/example, exception, multi-fact, and not-in-source. Evaluation calls use the GitHub Copilot CLI with tools and MCP servers disabled; actual response model IDs are checked. A role set to a `claude-*` model (for example `HOLDOUT_ANSWER_MODEL=claude-sonnet-5-5`) runs through the Claude Code CLI (`claude -p`) instead, with tools, MCP servers, settings files and slash commands off and a fixed system prompt; the reply must report only the requested model. Defaults are GPT-6.2 Sol (author), Gemini 4 Neon (rubric reviewer), Grok 4.7 (answerer), MAI Code 2 and Kimi K3 (blind judges), and GPT-6.3 Astra (adjudicator). Override roles with `HOLDOUT_QUESTION_MODEL`, `HOLDOUT_REVIEW_MODEL`, `HOLDOUT_ANSWER_MODEL`, `HOLDOUT_JUDGE_A_MODEL`, `HOLDOUT_JUDGE_B_MODEL`, and `HOLDOUT_ADJUDICATOR_MODEL`. Run `npm run benchmark:answers:holdout -- <phase> tmp/answer-holdout` in order: `prepare`, `answers`, `judge-a`, `judge-b`, `adjudicate`, `score`; use a fresh directory for each run.

To select new pages from a JSON candidate pool, set `HOLDOUT_URLS_FILE` to a manifest containing `categories: { "category-name": ["https://…"] }` and optionally `HOLDOUT_PAGES_PER_CATEGORY` (default `5`). Set `HOLDOUT_EXCLUDE_URLS_FILE` to a prior frozen holdout JSON file to exclude every URL in its `pages` array. Selection skips known and supplied prior holdout URLs and favors distinct hosts within each category. For unusually long full-page prompts, `TOKEN_XRAY_COPILOT_TIMEOUT_MS` increases the per-call timeout (default `300000`), and `HOLDOUT_ANSWER_CONCURRENCY` changes answer-generation parallelism (default `7`). The questions, answers, reviews and results stay in the specified run directory.

The answer arms are full Markdown, single-call ranked Markdown, and no document (answer from knowledge if possible). Both document arms use the same instructions. The no-document arm is a comparison for prior knowledge, not an evidence-retention measure. The AI judges and adjudicator receive frozen official source text and shuffled answers without the retrieval arm. Invalid rubrics stay in the original gate denominator and are reported separately. Correctly identifying missing facts counts as correct only for not-in-source items. Receipt tokens measure serialized MCP requests and responses with `o200k_base`; tool discovery, provider framing, model reasoning, and generated answers are excluded from that transport figure.

On the frozen **125-question, 25-page** set the optimized call returned exactly the same Markdown as the two-step top-five policy. Direct Markdown totaled **492,550 tokens**, two-step MCP **380,690**, and single-call MCP **318,009** (35.4% below direct Markdown). The number of questions costing more than direct Markdown dropped from **45 to 25**. The aggregate reduction was **34.5% on answerable questions alone**; the result is not driven by the 25 not-in-source questions. An exact rendered-text check found all authored quotes in full Markdown for **100/100** answerable questions and in ranked Markdown for **96/100** (195 of 200 individual quotes). A missing quote is not necessarily a missing fact: the same fact can appear elsewhere in equivalent wording.

Length was a useful post-hoc diagnostic: below 1,000 full-Markdown tokens, single-call MCP cost more on **10/10** questions; at 4,000 tokens or above, it cost more on **1/60**, with **41.5% aggregate savings**. These bins are descriptive, not a validated routing threshold. The generation-only prompt text also went from 502,096 tokens for full Markdown to 279,396 for ranked Markdown; do not add that reduction to the RPC savings because the same documentation appears in both measures.

Sonnet 5.5 generated **375 answers**. Two arm-blind AI assessments agreed on **343/375** labels before independent adjudication; these are not human grades. Adjudication flagged six invalid rubrics (MDN 2, ROS 2 4), including contradictory source guidance and a question whose rubric requested multicast ports for a unicast query. The proposed gate counts invalid items in the original denominator rather than silently dropping them.

| Answer context | Correct / all 125 | Correct / valid 119 |
|---|---:|---:|
| Full Markdown | 119/125 (95.2%) | 119/119 (100%) |
| Single-call ranked Markdown | 117/125 (93.6%) | 117/119 (98.3%) |
| No documentation | 50/125 (40.0%) | 50/119 (42.0%) |

On the 24 valid not-in-source items, both document arms recognized the gap on **24/24**, versus **1/24** without documentation. There were two paired regressions: the AWS SQS response contained all three reference quotes and the right JSON but added incorrect behavior for a disabled option; the React portal response missed the accessibility guidance and incorrectly said it was absent. The first is a generation error despite retained evidence, and the second is a retrieval coverage error.

**The predefined gate did not pass.** Savings and the accuracy gap versus full Markdown passed their thresholds, but 93.6% on the original denominator missed 95% overall, and ROS 2 was 21/25 (84%) on that denominator because of four invalid labels, not observed wrong ranked answers on valid ROS 2 items. The 98.3% on valid items is diagnostic, not a replacement gate. This holdout is now consumed; validate a new independently checked rubric set before making a stage-wide accuracy claim.

### Broad cross-domain answer holdout

A new 125-question run sampled five pages from each of five categories in a preverified 250-URL pool: technical docs, news, engineering blogs, finance/macro, and Wikipedia. All 25 selected pages returned HTTP 200 and extracted without a partial-page flag. All 125 rubrics passed distinct-model prevalidation. Models were GPT-6.2 Sol (author), Gemini 4 Neon (rubric reviewer), Grok 4.7 (answerer), MAI Code 2 and Kimi K3 (blind judges), and GPT-6.3 Astra (adjudicator); no Claude CLI was used.

| Answer context | Correct / all 125 |
|---|---:|
| Full Markdown | 124/125 (99.2%) |
| Single-call ranked Markdown | 121/125 (96.8%) |
| No documentation | 27/125 (21.6%) |

Every category passed the predefined gate: technical docs 24/25, news 25/25, engineering blogs 25/25, finance/macro 24/25, and Wikipedia 23/25. There were four paired losses and one gain; the gate permits at most six losses. Aggregate MCP transport was 380,465 tokens versus 1,900,985 for direct Markdown (80.0% savings), though 28/125 individual MCP reads still cost more than full Markdown. The four losses were: a TypeScript multi-fact answer missing the erased-types section; a Federal Reserve answer missing a footnote exception; a Wikipedia QE answer omitting the affected borrowers; and another Wikipedia answer omitting the bond-yield explanation even though both source quotes were selected. These misses motivated query-phrase/entity ranking, exception synonyms, reference-section handling, and clearer answer-completeness instructions; the post-fix results are reported below. Short-page cost inversions remain an MCP-call overhead limitation: callers that already have full Markdown should choose it before invoking the tool.

**This run passes the stated low-stakes gate and supports proceeding to stage 2, not a general accuracy guarantee.** The 250 URLs were a candidate pool; only 25 pages were evaluated, and all Wikipedia pages share one host. The judges disagreed on 35/375 answer labels before adjudication. There was no human grading, so the result remains AI-only and should not be used to claim high-stakes or population-wide accuracy. Artifacts are saved in the Copilot session files under `holdout-wide-v6/`.

### Post-fix page-disjoint holdout

After targeted tuning on an exploratory v7 set, a fresh v8 holdout used 25 previously unseen, complete pages (five each across technical docs, news, engineering blogs, finance/macro, and Wikipedia). An oversized Wikipedia AI page was replaced before scoring because its 453 KB full-Markdown prompts repeatedly timed out; the scored replacement was a complete Hash table page. All 125 rubrics passed prevalidation, with no invalid questions.

| Arm | Correct |
|---|---:|
| Full Markdown | 124/125 (99.2%) |
| Single-call ranked Markdown | 122/125 (97.6%) |
| No documentation | 35/125 (28.0%) |

Domain results were technical docs 24/25, news 25/25, engineering blogs 25/25, finance/macro 23/25, and Wikipedia 25/25. The two paired losses were retrieval misses: the GitHub Actions workflow path and a Minneapolis Fed listing range were outside the selected sections. Full Markdown retained 97/100 quoted evidence blocks; ranked Markdown retained 95/100. The two judges disagreed on 22/375 labels before adjudication. No human grading was performed.

MCP transport used 335,887 tokens versus 1,572,555 for direct Markdown (78.6% aggregate savings), but 42/125 individual single-call reads still cost more than full Markdown. **The predefined low-stakes gate passed**: every domain was at least 90%, overall ranked accuracy exceeded 95%, accuracy loss was within 5 points, and aggregate savings exceeded 30%. This supports proceeding to stage 2, not a general or high-stakes accuracy guarantee. The v8 set is now consumed; the two retrieval misses and per-page cost inversions remain explicit limitations. Artifacts are in the Copilot session files under `holdout-wide-v8/`.

### Adaptive-client fresh holdout (v9)

V9 froze 125 new questions on 25 pages unseen in v5–v8 (five per domain), using the same Copilot-only pipeline: GPT-6.2 Sol authored, Gemini 4 Neon audited rubrics, Grok 4.7 answered, MAI Code 2 and Kimi K3 graded blind, and GPT-6.3 Astra adjudicated disagreements. Before any answers were generated, nine candidates were replaced: three failed rubric review or the minimum-length check (Node.js Learn, Rust Book chapter 1, a navigation-only Treasury page), one returned HTTP 403 (IOSCO), one was the oversized page that timed out in v8 (Wikipedia AI), and four extracted partially (SQLite, Elastic, an AWS blog, FSB). Freezing now rejects partially extracted pages before authoring questions.

The evaluator adds an `adaptive` arm: during preparation, `readAdaptive()` chooses a route for each question, and the selected Markdown must exactly match the full or ranked prompt, so that arm inherits the same blind grade.

| Arm | Correct | Transport tokens | Individual reads costlier than full |
|---|---:|---:|---:|
| Full Markdown | 122/125 (97.6%) | 1,428,235 | — |
| Ranked sections | 123/125 (98.4%) | 318,929 (−77.7%) | 46/125 |
| Adaptive client (46 full, 79 ranked) | 122/125 (97.6%) | 307,019 (−78.5%) | 0/125 |
| No documentation | 26/125 (20.8%) | — | — |

All 125 rubrics remained valid; judges agreed on 90.1% of labels before adjudication. The full, ranked, and adaptive arms each scored at least 23/25 in every domain (the no-documentation baseline ranged from 0/25 to 12/25), and both the ranked and adaptive arms passed the low-stakes gate. Complete quote retention was 99/100 for full and ranked. Ranked selection had one paired loss (a CFTC question about the "second item" of a numbered checklist, a positional reference that keyword ranking does not resolve) and two gains, where full-page answers added unsupported claims. Grades come from one answer sample per prompt and no human review.

### Positional, summary, and page-ranking evaluation (v10–v11)

**Page ranking** was measured without model calls on the 400 answerable questions from v6–v9. Each question's source page was mixed with four other pages from the same domain. `rank_pages` put the source page first for **95.0%** (top-2: 98.5%, MRR 0.972), versus 87.5% for whole-page term matching and 20% for random order. The largest gains were on Wikipedia (95.0% vs 78.8%) and technical docs (95.0% vs 81.3%). These questions were written from their pages, so overlap with page vocabulary is higher than in real search queries.

**Positional and summary answers** used a new `HOLDOUT_QUESTION_SET=intent` profile (positional item, positional section, summary) with the same Copilot-only blind pipeline. Rubric review rejected pages whose "lists" were inline prose or navigation and news pages without body subheadings, so v10 has 23 pages (news has only 3).

- **V10 (69 questions)**: a detection check on the frozen questions, before any answers, found that 25/46 positional questions were not detected ("last top-level section", "listed second among", "third recommendation"). This was fixed before answering, so v10 is not a fresh detection test. Full Markdown scored 50/68 valid, and selected reads scored 25/68, with transport −83.6%. Summaries scored **0/23** because the first-sentence digest omitted required points and models then claimed the page lacked them. Section-order questions scored 6/22 vs 11/22 because the selected section alone could not show its position. Both causes were fixed after seeing these answers: summaries now send the whole page when it fits, otherwise a budget-sharing condensed page, and section reads add the outline line.
- **V11 (27 fresh questions on 9 unseen pages, answered and graded after all fixes)**: 26 valid (one rubric was ambiguous about Wikipedia heading levels). Judges agreed on 92.6% of labels before adjudication.

| V11 category | Full Markdown | Adaptive client | Adaptive transport vs full |
|---|---:|---:|---:|
| Positional item | 9/9 | 7/9 | −76.8% |
| Positional section | 8/8 | 8/8 | −83.4% |
| Summary | 6/9 | 4/9 | −66.2% (5/9 routed full) |
| **Total** | **23/26 (88.5%)** | **19/26 (73.1%)** | **−75.5%**, 0/27 costlier than full |

Fresh v11 wording was detected for 23/27 questions. The misses were two implicit summaries ("how does the page guide a developer from … to …") and two positional nouns ("second topic", "third caption"). Both undetected summaries fell back to keyword ranking and were graded incorrect. Section-order questions now match full Markdown, but this set is small. Positional items and implicit summaries were **below the 5-point accuracy-loss gate** on selected text, which led to the full-page routing policy below. Grades come from one answer sample per prompt and no human review.

**Routing policy after v11.** The Node client (`readAdaptive`) and MCP `read_adaptive` tool send the full Markdown for Nth-item/row questions, unless the caller sets an explicit `maxTokens` that the page exceeds. MCP summary reads keep all main-content sections but omit bibliography/reference and external-link sections; mention sources in the query to retain the whole page. `read_adaptive` also accepts `intent: "summary"` when wording evades automatic detection. Section-order questions stay selective. `read_relevant` remains the explicit ranked-section-only tool; for full-page intents on longer pages its receipt sets `fullPageRecommended: true`.

### Truncated-fetch baseline

Agent fetch tools often return only the first part of a page (Copilot `web_fetch` defaults to 5,000 characters, max 20,000). `npm run benchmark:truncation -- <step> <graded-holdout> <out>` adds those arms to an already graded holdout. Truncated prompts that equal the full prompt reuse its grade. All others were answered by the same model (Grok 4.7), graded blind by MAI Code 2 and Kimi K3, and adjudicated by GPT-6.3 Astra. The truncated input here is this project's clean Markdown, which is already shorter than typical fetch output, so these arms are an optimistic version of a real truncated fetch. The adaptive column reuses the full or ranked grade whose prompt it exactly matches, with the current policy.

| Set | Full Markdown | First 5,000 chars | First 20,000 chars | Adaptive client |
|---|---:|---:|---:|---:|
| v9 standard (125 valid) | 122 · 1,428k tokens | 67 · 168k | 102 · 414k | **123 · 308k** |
| v11 positional item (9) | 9 · 94k | 4 · 12k | 7 · 35k | **9 · 63k** |
| v11 positional section (8 valid) | 8 · 94k | 0 · 12k | 7 · 35k | **8 · 16k** |
| v11 summary (9) | 6 · 94k | 0 · 12k | 6 · 35k | 6 · 94k (full page) |

On v9, a 20,000-character fetch used 35% more tokens than the adaptive client and was 21 answers less accurate (81.6% vs 98.4%). Its input was cut short on 40 of the 125 questions. The 5,000-character default lost nearly half of the answers. For summaries, the adaptive client now costs the same as full Markdown. That is the accepted trade-off: savings come from the other question types. V10 truncation arms are in the session artifacts too, but its section-order arm predates the outline fix, so it is omitted here.

**Tokenizer fix.** A git-scm page contained a 94,395-character whitespace run. js-tiktoken rescans every adjacent pair on each BPE merge, so this one pre-token took 22 minutes. Long pre-tokens now use the same lowest-rank, leftmost merge rule with a heap: identical token IDs (19,977 for that page; 400 randomized comparisons matched) in 129 ms.

### MCP adaptive fresh intent holdout (v12)

To evaluate the server tool instead of the Node client, run `npm run benchmark:answers:holdout -- prepare <run-dir> --mcp-adaptive` on a frozen holdout, then run the ordinary answer and blind scoring steps. This mode calls `read_adaptive` over MCP and counts its actual JSON-RPC request and response, including the receipt on full-page reads. It reuses a blind grade only when the Markdown exactly matches one of the graded arms.

On 18 fresh questions across six unseen technical and public-reference pages, `read_adaptive` scored **15/18**, `read_relevant` **13/18**, and full Markdown **15/18**. Adaptive scored 6/6 on ordinal items, 6/6 on section order, and 3/6 on summaries; full Markdown scored 6/6, 4/6, and 5/6, respectively. Both summary questions that automatic detection misrouted were answered correctly with full Markdown. `intent: "summary"` now lets clients force that route for those phrasings. Adaptive used 125,458 JSON-RPC tokens versus 168,816 body-only tokens for direct full Markdown (25.7% fewer); `read_relevant` used 63,111 JSON-RPC tokens. The auto-detected adaptive arm did not pass the accuracy and savings gate on this targeted set. Two blind judges agreed on 48 of 54 answer grades before adjudication.

### Explicit summary override holdout (v13)

Use `prepare <run-dir> --mcp-declared-summary` with the same evaluator to compare both MCP routes. It supplies `intent: "summary"` only to questions labeled summary in the frozen rubric, meters both calls, and requires exact Markdown equality before sharing any blind grade. This tests the override when a caller knows the intent, not whether an agent would set it correctly.

On six new pages (React Effects, MDN Flexbox, Python data structures, tidal power, geothermal power, and pumped-storage hydroelectricity), both adaptive routes scored **15/18** versus **16/18** for direct full Markdown and **11/18** for `read_relevant`. Both adaptive routes matched the full Markdown on all six summaries (5/6 correct); automatic routing already detected all six. The one adaptive loss against full Markdown was a section-order question (4/6 vs. 5/6). The declared route used 236,861 JSON-RPC tokens versus 328,134 full Markdown body tokens (27.8% fewer), below the 30% savings gate. Two additional, ungraded paraphrases tested the override directly: React Effects and geothermal power both switched from sections to byte-for-byte full Markdown only when the caller supplied `intent: "summary"`.

### Summary body without reference lists (v14)

The evaluator's `prepare <run-dir> --mcp-summary-body` mode adds a separately answered and blindly graded arm for summary output with reference lists removed. It also checks that the MCP response exactly equals the analyzed page with only those sections removed; those answers do not reuse grades from full Markdown or selected sections.

On six new pages (MDN regular expressions, Python errors, React escape hatches, mangroves, coral reefs, and soil), the reference-free summary body scored **5/6**, compared with **4/6** for full Markdown and **3/6** for ranked sections. In the complete adaptive route, accuracy was **17/18** versus **15/18** for full Markdown. The summary-body MCP responses used **137,475 JSON-RPC tokens** versus **284,201 full-Markdown body tokens** for those six questions (51.6% fewer). Across all 18 questions, adaptive used 442,856 tokens versus 852,603 full-Markdown body tokens (48.0% fewer). The blind judges agreed on all 60 answers before adjudication; no questions were flagged invalid. This is a small targeted sample, not a general accuracy guarantee.

On the independent v15 replication (18 questions on MDN JavaScript objects, Python classes, React reducers, heat pumps, district heating, and paper recycling), the reference-free summary body scored **4/6** versus **5/6** for full Markdown. Both routes retained all summary evidence quotes; the one paired loss omitted namespace and scope definitions that were still present in the Python classes context. Summary bodies alone used 104,626 tokens versus 131,643 (20.5% fewer); including the adaptive MCP requests and responses, the count was 110,500 (16.1% fewer than the full body alone). Across all questions, adaptive scored **16/18** versus **17/18** and used 214,393 JSON-RPC tokens versus 394,929 full-Markdown body tokens (45.7% fewer). The adaptive accuracy gate did not pass. Two blind judges agreed on 56 of 60 answer grades before adjudication.

### Mixed paired holdout

Freeze a new manifest with `HOLDOUT_QUESTION_SET=mixed` and an exclusion list of prior pages. This creates six question types per source: lookup, multi-fact, not-in-source, item order, section order, and whole-page summary. The author is asked to use implicit summary phrasing on alternating pages. The rubric reviewer checks the questions before any answers are generated.

Run `npm run benchmark:answers:holdout -- prepare <run-dir> --mcp-paired`, then `answers`, both blind judges, `adjudicate`, and `score`. This compares full Markdown with the actual `read_adaptive` payload, without giving the tool the rubric's category. Exactly identical prompts are answered and graded once; different prompts are answered and graded separately. The report shows paired losses and gains, accuracy by domain and question type, and MCP request/response tokens versus direct full-Markdown body tokens. The overall accuracy, per-domain accuracy, accuracy-loss, and savings thresholds are unchanged.

On v16, six audited questions were authored for each of 30 new pages across language docs, engineering guides, public services, financial references, and encyclopedias. The author was GPT-6.2 Sol, rubric reviewer Gemini 4 Neon, answerer Grok 4.7, blind judges MAI Code 2 and Kimi K3, and adjudicator GPT-6.3 Astra; all were run through Copilot CLI. Two section-position questions were invalidated because the frozen plain-text source had lost the heading levels needed to verify their ordinal. On the remaining **178 valid questions**, adaptive scored **149/178 (83.7%)**, versus **170/178 (95.5%)** for full Markdown: 22 paired losses and one gain, an **11.8 percentage-point** accuracy drop. The judges agreed on 314/319 answer labels (98.4%) before adjudication.

| Question type | Full Markdown | Adaptive |
|---|---:|---:|
| Lookup | 29/30 | 28/30 |
| Multi-fact | 29/30 | 28/30 |
| Not in source | 29/30 | 28/30 |
| Positional item | 29/30 | 29/30 |
| Positional section | 26/28 | 16/28 |
| Whole-page summary | 28/30 | 20/30 |

Adaptive used 826,654 JSON-RPC tokens versus 2,166,876 full-Markdown body tokens (**61.9% fewer**). The sample-size and token-savings gates passed; overall/per-domain accuracy and allowed-loss gates failed. Summary results isolate detection from extraction: all 15 explicit summary requests routed to `body` and scored 13/15, equal to full Markdown; among 15 implicitly phrased summaries, only one returned `body`, 13 fell back to ranked sections, and accuracy was 7/15 versus 15/15 for full Markdown. Positional-section reads had ten fewer correct answers. Savings varied by domain: the short public-service set used 3.0% more tokens, while the other four domains saved 30.0–74.6%. This independent holdout does not support an accuracy-preserving savings claim for the current adaptive policy.

### Conservative summary and section-position routing

After v16, summary detection was broadened for whole-page phrasings and questions that enumerate four or more interrogative clauses about a page. Section-position queries now recognize explicit H1–H6 references, count contiguous heading groups at the requested level, omit common navigation/feedback headings, and fall back to full Markdown (or a bounded full-page digest) if the requested section cannot be resolved. Mixed holdouts now preserve heading levels in a separate source block so ordinal rubrics can be checked against the actual hierarchy.

A route-only replay of the consumed v16 questions changed the summary routes from 13 section selections to 29 body reads and one full-page read. Its measured savings fell from 61.9% to **56.6%**. The answers were not regenerated or regraded, so this replay is a routing diagnostic—not independent evidence that accuracy improved. A new heading-preserving holdout is required to assess the fix.

After the v18 targeted holdout (section position: adaptive 17/22, full Markdown 21/22), four section-counting causes were fixed, each with a minimal HTML regression test. (1) Tables and the split parts of one long section now count as one section. Previously, a table between `Evolution (1/4)` and `Evolution (2/4)` made the section count several times. (2) On a page without an H1, a lone top heading, or one that repeats the page title, is treated as the title, and counting starts at the level below it. An explicit "H2" or "level-two" in the question still wins. A title-like heading with sibling headings at the same level is treated as ambiguous and gets the full page. Trailing `#` permalinks are dropped from the outline. (3) A table-of-contents heading is counted only when the question says to count it. A question that mentions the table of contents without saying whether to count it gets the full page. (4) The `Selected:` line now states the heading level, for example `H2 "The basics"`. The v18 questions are consumed, so they can serve only as a routing diagnostic for this change, not as evidence that accuracy improved. That replay and a new holdout have not been run yet.

Follow-up fixes and a route-only check on new pages. Later parts of a long section now stay in one outline entry even when only the first part carries a `#` permalink. Before this fix, `nodejs.org/api/stream.html` listed `Types of streams` twice. Level wording such as "level-two" is read only before the section noun. Feedback blocks such as "Help improve MDN" are no longer counted as article sections. With the real HTML of the four v18 misses (fetched live, not the frozen snapshot), all four select the expected heading. Two new page sets were then checked: 22 pages (44 questions) and a different 22 pages (40 questions), from Wikipedia, MDN, Python docs, Node.js, martinfowler.com and the Bank of England. Expected headings came from the pages' raw H1–H3 tags, with page-feedback and recirculation blocks left out by hand. On those sets the selected heading matched 44/44 and 40/40, with no full-page fallbacks. Token savings against full Markdown were 94.8% and 93.4%. This checks routing only. No answers were generated or graded. The first set was used to find the MDN issue, so only the second set is unseen. One known gap remains: an H2 inside an `<aside>` sidebar (martinfowler.com's practical-test-pyramid) is counted as a section, because the Markdown no longer records that it came from an aside.

**v19 mixed paired holdout (180 questions, 179 valid).** Full Markdown answered 174/179 correctly (97.2%) and adaptive 168/179 (93.9%), at 1,080,864 vs 608,376 tokens (43.7% saved). Adaptive lost 7 questions to full Markdown and gained 1. The accuracy drop, sample size and token gates passed. The overall 95% and per-domain 90% accuracy gates failed: public explainers 26/29 and help centers 26/30. Section position scored 23/29 adaptive vs 26/29 full Markdown. One section-position question was ruled invalid because its rubric named the third H2 instead of the second.

Replaying the 7 losses on the frozen HTML (adaptive bodies were byte-identical to the evaluated prompts) found four routing causes, now fixed:
- The analyzer deleted `<h2 id="recommendations-for-specific-setups">` because its ad-block rule matched the heading itself, so both reads lost that section (Netlify).
- A site-banner H2 placed before the H1 was counted as the first section below the title (AWS blog).
- An unmentioned on-page contents heading ("In this article") before the target section makes the count ambiguous, so those questions now get the full page (Dropbox).
- When the selected sections already make up at least 70% of the page, the whole page is sent (Slack: 74–81% selected but missing the answer).

Three losses are left as answer errors: two answers that picked the correct section but omitted rubric details (MathWorld, encyclopedia.pub) and one unsupported "No." on a not-in-source question (IRS). A rule that sends the full page whenever a query word is absent from the page would have moved 90 of 180 questions to the full page and cut savings to about 10%, so it was not adopted.

A route-only replay of the consumed v19 questions now selects the rubric heading or sends the full page for every valid section-position question, at 49.5% text-token savings, the same as before. Earlier route checks on new pages still have no wrong selections. The contents rule sends martinfowler.com articles to the full page (12 of 84 questions), which lowered their savings from 94.8% and 93.4% to 91.4% and 91.2%. The 70% threshold was chosen on v19 data, and none of these replays regenerated or graded answers. If the full-page answers repeat, the four fixed losses would bring adaptive to 172/179, but public explainers would still sit at 26/29. A new holdout (v20) is needed to measure the effect.

**v20 mixed paired holdout (180 questions, all valid).** V20 is the new holdout that measures the v19 fixes. It has 30 previously unused pages, five in each of six domains: API docs, guides, encyclopedias, engineering articles, public explainers and help centers. GPT-6.2 Sol wrote the questions and Gemini 4 Neon reviewed them through Copilot CLI before any answers were generated. After 129 of 300 answers, the Copilot monthly quota ran out (HTTP 402, resets 2027-01-01). Those Grok 4.7 answers were set aside unscored. All 300 answers were then regenerated through the Claude CLI with tools, MCP servers and settings files turned off: Sonnet 5.5 answered, Opus 5.5 and Haiku 5.5 graded blind, and Fable 5.2 adjudicated. Both arms in this run were answered by the same model, so the paired comparison and the gates hold. Absolute accuracy is not directly comparable with v19, which Grok 4.7 answered.

Full Markdown answered 176/180 correctly (97.8%) and adaptive 169/180 (93.9%), at 1,598,358 vs 795,501 tokens (50.2% saved). Adaptive lost 7 questions to full Markdown and gained none. The judges disagreed on 14 of 300 answer labels before adjudication, and no rubric was ruled invalid. The sample-size, accuracy-drop (3.9 points) and savings gates passed. The overall 95% and per-domain 90% accuracy gates failed again: public explainers scored 26/30. By domain, adaptive scored API docs 28/30, guides 30/30, encyclopedias 27/30 (full Markdown also 27/30), engineering articles 28/30, public explainers 26/30 and help centers 30/30. Section position scored 25/30 adaptive vs 28/30 full Markdown, and summaries 27/30 vs 29/30. Summary reads used 5.0% more tokens than full Markdown, because the adaptive response adds its outline and receipt to a body that is nearly the whole page.

Replaying the 7 losses on the frozen HTML found three routing causes, now fixed:
- The SQLite `CREATE TABLE` page numbers its top-level sections as H1s (`# 1. Syntax` … `# 4. Constraint enforcement`) under a `<title>` with no H1 of its own. The first H1 was taken as the title, so H2s were counted, and "the fourth top-level section" became `3.3. The COLLATE clause`. Three or more H1s that do not repeat the title are now counted as the top-level sections.
- Slack's "more posts" cards after the article are H2s whose whole text is a link to another post. They were counted as sections, so "the last H2, excluding recommended posts" picked a teaser. Two or more such link-only headings at the end of the page are now left out of the count.
- "How does the fact sheet explain malaria as a whole…" was not detected as a summary, because "fact sheet" was not in the list of words for the page. "Fact sheet" and "explainer" are now recognized, and the question routes to the reference-free body.

Two losses were retrieval misses that the routing fixes do not touch. cancer.gov's "There are more than 100 types of cancer" sits in a chunk that ranked below the subtype sections. SQLite's `BINARY` default collation is in `3.3. The COLLATE clause`, which was not selected for a question that says "collation". Two more were answer omissions where the right section was delivered (Discord's second H2 and the NCSC summary, both with all or most rubric quotes present).

A route-only replay with the fixes changes exactly those three v20 questions and none of the 180 v19 questions or the earlier v2–v4 answer holdouts. Savings on the v20 replay move from 51.2% to 51.1%. Each fix has a minimal HTML regression test that fails on the previous code. No answers were regenerated or graded for the new routes. If they were answered as well as full Markdown, adaptive would reach 172/180, and public explainers 27/30. That is a projection from consumed questions, not evidence. V20 is now consumed, so a new holdout (v21) is needed to measure these fixes.

**v21 mixed paired holdout (180 questions, all valid): the adaptive gate passed.** V21 measures the v20 fixes at commit `084f205`. It has 30 pages from hosts with no prior evaluated page, five per domain, picked by structure checks alone, as in v20: status 200, 800–8,000 words, at least four top-level sections, at least three long paragraphs, and an ordered list or table. No MCP route was run on any candidate. Five of the pages are unused v20 reserves (go.dev, fly.io, Spotify engineering, ECB, Zendesk). One candidate failed rubric review (CockroachDB: its positional item was a footer tag list) and was replaced in its slot by a reserve. All roles ran through the Claude CLI: Fable 5.2 wrote the questions and Opus 5.5 reviewed the rubrics, then Sonnet 5.5 answered, Opus 5.5 and Haiku 5.5 graded blind, and Fable 5.2 adjudicated. The answerer did not write the questions. With only four Claude models, the author is also the adjudicator and the rubric reviewer is also a judge.

Full Markdown answered 179/180 correctly (99.4%) and adaptive 178/180 (98.9%), at 1,042,212 vs 609,383 tokens (41.5% saved). Adaptive lost 2 questions and gained 1. All five gates passed: sample size, overall accuracy, per-domain accuracy (every domain at least 29/30), accuracy drop and savings. The judges disagreed on 14 of 305 answer labels before adjudication, and no rubric was ruled invalid. Section position scored 28/30 adaptive vs 30/30 full Markdown. Item-position and summary reads, which send the whole page or its body, used 1.4% and 7.8% more tokens than full Markdown because of the outline and receipt added to them.

This is the first run with Claude-written questions. Full Markdown scored higher than on v20 (179 vs 176), so these questions or pages may be easier than v20's, and absolute accuracy should not be compared across v19–v21. The paired comparison inside the run is what the gate measures. Grading is AI-only, with no human review.

Both losses were routing errors, now fixed. The Merck Manual question asked for the "third-from-last H2", which was read as the third H2. Positions written as "third-from-last", "second to last" or "penultimate" now count back from the end. The NHTSA question counted H1s "after the page title "Seat Belts"", but the page's `<title>` differs from that H1, so the title H1 was counted as section 1. A title the question names in quotes now marks where counting starts. The one gain was a Click question where the full-page answer added an unsupported claim. A route-only replay changes exactly those two v21 questions and none in v20, v19 or v2–v4. Each fix has a regression test that fails on the previous code. V21 is now consumed, so these two fixes need a new holdout (v22).

**v22 mixed paired holdout (180 questions, all valid): the adaptive gate passed again.** V22 measures the code at `7701d6a`, which adds the two v21 fixes. It was built the same way as v21: 30 new pages chosen by structure checks alone, questions by Fable 5.2, rubric review by Opus 5.5, answers by Sonnet 5.5, blind grading by Opus 5.5 and Haiku 5.5, and adjudication by Fable 5.2, all through the Claude CLI. Five candidates were rejected in rubric review, four of them replaced in their slots by reserves. The fifth (Encyclopedia Virginia) passed when its questions were rewritten on a resumed run. Public explainers had no new candidate with an ordered list or table, so four unused v20 reserves and one bullet-only page (CISA) fill that domain.

Full Markdown answered 178/180 correctly (98.9%) and adaptive 172/180 (95.6%), at 1,054,962 vs 602,136 tokens (42.9% saved). Adaptive lost 6 questions and gained none. All five gates passed. Every domain scored at least 28/30. The judges disagreed on 8 of 302 answer labels before adjudication, and no rubric was ruled invalid. Section position scored 30/30 in both arms.

Two v22 questions used the counting-from-the-end fix ("fourth-from-last H2" on ProofWiki, "third-from-last H2" on the Deno 2.0 post). Both selected the right section (15 of 18 and 8 of 10) and were graded correct. A replay with the pre-fix code (`084f205`) would have selected sections 4 and 3 instead. No v22 question named the page title in quotes, so the named-title fix is covered only by its regression test.

All 6 losses were retrieval misses: the ranked sections left out the answer, and the answer then said the documentation did not give it. They were the Quarkus test port, Ptolemy's Theorem in ProofWiki's eighth proof, CISA's 16-character minimum, Todoist's `every` start date, and a not-in-source question on BetterHealth, where the answer guessed that unsent sections might hold the dose. The sixth was a TypeScript 5.0 whole-page question ("explain this … announcement as a whole") that was not detected as a summary, because "announcement" is not in the list of words for the page, and the performance section was not selected. No routing change was made after v22.

**Changes after v22 (retrieval misses).** V22's six losses all came from ranked sections that left out the answer, so three general changes followed, without fitting any one question. (1) Section ranking also matches the start of a question word's stem, so "tests" finds `test-port` and "configured" finds "configuration". (2) When a ranked part of a long section is sent, the section's other parts and table chunks come too, in page order, if they total at most 1,000 tokens. (3) `read_adaptive` sends the full page when ranked sections would save fewer than 1,000 tokens (`minSavedTokens`; set it to 0 for the old rule). Summary detection also accepts "explain/describe … as a whole" at the start of a question and "announcement", "release notes", "entry", "chapter" and similar words as names for the page; v20's "fact sheet" fix had only added single words. An offline check counted how many questions with rubric quotes got every quote in the `read_adaptive` payload. Across v19–v22 and the earlier v2–v4 holdouts, this rose from 796 to 802 of 950 questions, with no question losing quotes, at a cost of 1 to 4 percentage points of savings per holdout. Those holdouts are consumed, so this check shows only what the changes do, not how accuracy changes. That needs v23.

**v23 mixed paired holdout (180 questions, all valid): the adaptive gate failed.** V23 measures the code at `5860878` (the changes after v22) on 30 pages from hosts never evaluated before, built as in v22 (Fable 5.2 questions, Opus 5.5 rubric review, Sonnet 5.5 answers, Opus 5.5 and Haiku 5.5 blind grades, Fable 5.2 adjudication). In rubric review, Strapi was replaced by PlatformIO, and the Eli Bendersky slot went to samwho, Sourcegraph and finally Josh Comeau after two more rejections. MNopedia passed on retry. Three slots relax the structure filter: Gentoo's handbook stands in the encyclopedia family, and MNopedia and the AAO glaucoma page have no ordered list or table. The pages are much larger than v22's (2.76M vs 1.05M full-Markdown answer tokens; the Minecraft wiki page alone is about 160,000 tokens).

Full Markdown answered 179/180 (99.4%) and adaptive 168/180 (93.3%) at 59.1% fewer tokens, with 11 losses and no gains. The overall, loss and family gates failed (encyclopedia 24/30). Six losses were section-position questions, each with a cause in the section counting: (1) "More on DTypes" and "Related Images" were dropped as recirculation widgets by their first words; (2) an H1 "Contents" heading on nLab dropped every section below it; (3) "Counting the introductory statement heading as the first H2 …, what is the third H2" was read as "first"; (4) "what is the heading of the last one" was not recognized as a section-position question; (5) "leaving out the references …" still counted References and a link block. Five were retrieval misses: two answers were in a 28,000-token OpenStreetMap tag table larger than the whole budget, one was ranked sixth behind oversized navigation tables on the Minecraft page, and two (Gentoo swap type codes, Airtable LOG default base) ranked 13th–19th.

**Changes after v23.** (1) A heading that starts like a recirculation widget ("Related …", "More on …", "Other articles of interest") is left out of the count only when its text is mostly links or under 40 words. (2) A contents heading is excluded on its own, not with the sections below it. (3) Ordinals in "counting X as the first" and "from the first one" are counting instructions, not the target. (4) "the last one" takes its noun from earlier in the question. (5) "Leaving out/excluding/not counting the references" drops reference sections from the count. (6) A ranked section larger than the whole budget no longer takes one of the `maxSections` places. A table section that is too large is replaced by its rows that match the question (pipe or HTML tables, at most 2,000 tokens, page order, with a note giving the row count), and the next ranked section still gets its place. Replaying v19–v22 and v2–v4 changed no selected section; two outlines gained a "Related …" heading whose text is prose (MedlinePlus, Appropedia), and two v20 API-docs payloads gained table rows. On v23, the six section-position payloads now point at the right section. The offline quote check went from 927 to 935 of 1,050 questions with every rubric quote in the payload (v23: 125 → 132; v20: +1), with none losing quotes and savings within 0.4 points. The Gentoo and Airtable misses are left as retrieval limitations. V23 is consumed; v24 measures these changes.

**v24 mixed paired holdout (180 questions, all valid): the adaptive gate passed, with cheaper evaluation models.** V24 measures the code at `b3c9667` (the changes after v23) on 30 pages from hosts never evaluated before. Questions were again written by Fable 5.2 and reviewed by Opus 5.5. To save usage, the user asked for cheaper models in the rest of the run: answers by Haiku 5.5, blind grades by Sonnet 5.5 and Haiku 5.5, and adjudication by Sonnet 5.5. So v24's accuracy is not directly comparable with v21–v23 (Sonnet answers). Both arms still use the same answerer, so the paired loss count measures the same thing. Haiku grades Haiku's answers and Sonnet adjudicates its own disagreements, so grading is less independent than before. In rubric review, the help-centers slots went from MediaWiki formatting help to Krita and then MediaWiki table help, and from HandBrake to Zotero and then the Nextcloud user manual. VideoLAN, MusicBrainz and darktable passed on retry.

Full Markdown answered 169/180 correctly (93.9%) and adaptive 171/180 (95.0%), at 1,171,272 vs 662,423 tokens (43.4% saved). Adaptive lost 2 questions and gained 4. All five gates passed; overall accuracy is exactly at the 95% threshold. Every domain scored at least 27/30. The judges disagreed on 13 labels before adjudication (agreement 0.957), and no rubric was ruled invalid. Section position scored 28/30 adaptive vs 29/30 full. Item position scored 27/30 in both arms, at nearly full-page cost (2.1% saved).

Of the 2 losses, one was a Factorio lookup: the ranked tables gave the answer a second oil-processing figure from the advanced recipe, which it reported as a discrepancy. In the other, the right section was selected (Alzheimer's Society, second H2), but the answer repeated the outline's "section 2 of 11" while the grader counted 14 H2 headings in the source, and it added a false detail. The 4 gains were full-page answers that added unsupported details (an inch conversion, a medication link, a reversed CSS rule, a misread "5 + 100" recipe column).

**v25 mixed paired holdout (180 questions, all valid): the adaptive gate failed.** V25 measures the same code as v24 (`b3c9667`) on 30 more pages from hosts never evaluated before, with v24's models (Fable 5.2 questions, Opus 5.5 review; Haiku 5.5 answers, Sonnet 5.5 and Haiku 5.5 grades, Sonnet 5.5 adjudication). In rubric review, Poetry was replaced by JAX and NATS by Prometheus. One engineering slot went from Jepsen to Mechanical Sympathy, Gaffer on Games and finally 1024cores. New World Encyclopedia and restic passed on retry. Pydantic, psycopg, Epilepsy Society and OBS have no ordered list or table.

Full Markdown answered 167/180 (92.8%) and adaptive 160/180 (88.9%) at 47.9% fewer tokens, with 8 losses and 1 gain. The loss gate passed (8 ≤ 9), but the overall and family gates failed: API docs scored 24/30 adaptive and 27/30 full, and guides 23/30 and 24/30. With Haiku answering, full Markdown itself fell below the 95% overall threshold, so that gate measures the answerer as much as the routing. Three losses were section-position bugs, each a new phrasing: (1) "the last top-level (H2) section" was not recognized, because the parenthesis ended the noun phrase; (2) the Gitea H2 "Recommended server configuration" was dropped as a "Recommended" widget, because its own intro is a few words; (3) "the first second-level section … the fifth such section" was read as "second". The other five were answers that misdescribed what they had been given, for example saying the documentation contains only the sections it received (MLflow, OBS, NBCF), or adding false details (Pydantic validator order, League of Legends ward gold). One summary on a 54,000-token page was graded partial.

**Changes after v25.** (1) Parentheses no longer end the noun phrase after an ordinal ("last top-level (H2) section"). (2) An ordinal followed by "level" ("second-level") names a heading level and is skipped, unless a level number follows ("last level-two section"). (3) "Recommended" counts as a widget heading only on its own or as "Recommended stories/for you/reading/articles/posts/content". Replaying v19–v24 and v2–v4 changed no payload. On v25, the three section-position questions now select the right section. V26 measures these changes.

**Section-position reads with neighbours (after v25, decision D10; reverted after v26).** Over v19–v25, full Markdown answered "what is the Nth section heading?" questions 200/209 and the adaptive read 182/209; 19 of the 43 paired losses were these questions. D10 kept the server's pick but listed the headings it left out of the count as "(not counted: …)" and added the sections a different count would pick, placed after the pick. V26 showed this made things worse (below), and it was reverted.

**Developer-documentation holdout (v26 onwards).** `HOLDOUT_QUESTION_SET=developer` asks six questions per page the way a developer or coding agent would: lookup, config detail (option, default, return value, error code, flag, example value), exception, multi-fact, not in source, and one section-position question. Pages come only from API docs, guides, engineering articles and help centers. The score step now also reports `primaryGate`: at most 3% paired losses (`HOLDOUT_MAX_LOSS_RATE`), 30% savings and the sample-size minimums. Paired losses compare two answers by the same model, so this gate does not move with the answer model's strength; the stricter `adaptiveGate` is still reported. Both were fixed before v26 was frozen.

**v26 developer-documentation holdout (192 questions, all valid): the primary gate failed on section-position questions; fact questions held.** Code `9a063c4` (with D10). Questions by Fable 5.2, reviewed by Opus 5.5; answers by Haiku 5.5; grades by Sonnet 5.5 and Haiku 5.5; adjudication by Sonnet 5.5; judge agreement 0.947. Pages: eight each from API docs (Playwright, Jest, HTTPX, Hono, serde_json, Julia, Polars, asyncpg), guides (Caddy, uv, pnpm, Podman, MkDocs, Docusaurus, Alpine.js, Linode), engineering articles (Jake Archibald, matklad, sookocheff, Stack Overflow blog, Zerodha, Citus, Backblaze, Ralf Jung) and help centers (Heroku, Render, CircleCI, Codecov, PagerDuty, Neon, JetBrains, SonarQube Cloud). In rubric review, Elixir GenServer was replaced by Julia, and the Confluent post by TigerBeetle and then Zerodha.

| Question type | Full Markdown | Adaptive | Adaptive tokens saved |
|---|---:|---:|---:|
| Lookup | 32/32 | 31/32 | 40.1% |
| Config detail | 32/32 | 32/32 | 41.3% |
| Exception | 31/32 | 31/32 | 41.3% |
| Multi-fact | 32/32 | 32/32 | 44.2% |
| Not in source | 32/32 | 32/32 | 44.4% |
| Section position | 31/32 | 19/32 | 63.4% |

Overall 190/192 full and 177/192 adaptive at 45.8% fewer tokens: 13 paired losses (6.8%, above the 3% primary limit), no gains. The 160 fact questions were 158 vs 159 at 42.3% fewer tokens, with one loss (a Playwright lookup where the answer said the page did not explain a reason it does explain). Twelve losses were section-position questions. In nine of them the answer named the right heading but then described the page's order wrongly: it read the neighbouring sections D10 placed after the pick as coming after it on the page, or repeated the outline's "section 9 of 9" as if the page said it. Two picked a site block (Jake Archibald's "Contact", a Stack Overflow blog recirculation heading) and one counted the Citus intro heading as a section.

**Changes after v26 (decision D11).** D10 is reverted. `read_adaptive` now returns the full page for section-position questions whenever it fits `maxTokens`, with reason `section-position-needs-full-page`; `read_relevant` still returns the outline and one section for callers who ask for that. Replaying v24, v25 and v26 changes only section-position payloads. Had v26 sent those questions the full page, its scored answers would have given 1 paired loss (0.5%) at 35.2% fewer tokens, passing the primary gate. That is a replay of graded answers, not a new holdout.

**v27 developer-documentation holdout (192 questions, 191 valid): every gate passed.** Code `15d5196` (D11: full page for section-position questions), same models as v26, judge agreement 0.954. Pages: API docs (Redux, SWR, Kysely, MikroORM, Keras, Apollo Client, Scala, Effect), guides (esbuild, webpack, Rollup, ESLint, Apache httpd, nix.dev, Storybook, Symfony), engineering articles (DuckDB, EDB, InfluxData, Dragonfly, Sentry, Google Research, Prisma, Docker) and help centers (Stripe, Dokku, Woodpecker CI, Codeberg, UpCloud, Semaphore, Clerk, PostHog). In rubric review, Renovate was replaced by UpCloud; the guide slot went from AdonisJS to Qwik, refactoring.guru and Symfony. One section-position question was invalidated (the page's "Quick links" block made the count ambiguous).

Full Markdown answered 186/191 and adaptive 183/191 at **34.4% fewer tokens**, with 3 paired losses (1.6%) and no gains: the primary gate (≤3% losses, ≥30% savings) and the strict gate (95% overall, 90% per family, ≤5% loss) both passed. The 160 fact questions were **156 vs 159 at 43.6% fewer tokens**. Section-position questions went to the full page (27/31 both arms; the receipt makes them cost 11.5% more than the bare page). All three losses were retrieval misses: the sentence with the answer was not in the sections sent (Keras recursive-network limitation, Woodpecker "commands cannot be used with plugins or services", Semaphore's 50-job limit), and the answer said the documentation did not say. Guides saved only 7.7%: their pages are short, so `minSavedTokens` sent most of them whole.

**Changes after v27 (offline only, decision D12).** Over v19–v27, 15 of the 22 fact questions that full Markdown answered and the adaptive read did not were retrieval misses: the sentence with the answer was not in the sections sent. Two changes target them. (1) Section reads append up to five lines (about 220 tokens at most) from sections not sent that contain at least two of the question's terms, labelled with their section headings ("Other lines on this page that match the question…"); short paragraphs stay whole. (2) An H2 whose own text is an introduction of at most 150 tokens brings its subsections when the subtree fits in 1,000 tokens (Semaphore's "Job and block limits" → "Max jobs per block"). Offline, on 976 fact questions with quotes from v19–v27 and v2–v4, questions whose quotes all reached the adaptive payload rose from 948 to 959, none fell, and 15 of the 17 paired losses in that set now carry their quotes (6 before). The adaptive payload grew 7.2% (saving vs full Markdown 55.6% → 52.4% on those questions). The v27 misses were used to design the change, so this is a development check, not evidence; v28 measures it on new pages.

**v28 developer-documentation holdout (192 questions, 189 valid): every gate passed with no paired losses.** Code `d071271` (D12), same models as v26–v27, judge agreement 0.949. Pages: API docs (Litestar, Tortoise ORM, Sanic, Angular, Testing Library, React Redux, d3-scale, Phaser), guides (OpenResty, Istio, Linkerd, Skaffold, asdf, LocalStack, HAProxy, Maturin), engineering articles (Encore, Xata, MotherDuck, Temporal, Inngest, Ably, SigNoz, Tinybird) and help centers (Rollbar, OVHcloud, Codemagic, AppVeyor, Milvus, Qdrant, Weaviate, PhotoPrism). In rubric review, kind was replaced by OpenResty and Materialize by Encore. Three section-position questions were invalidated as ambiguous.

Full Markdown answered 182/189 and adaptive 184/189 at **51.9% fewer tokens**, with **0 paired losses** and 2 gains (in both, the full-page answer added a false detail). The 160 fact questions were **159 vs 157 at 64.7% fewer tokens**. Section-position questions went to the full page (25/29 both arms). Savings are higher than v27's 34.4% mostly because these pages are longer (1.65 million full-Markdown tokens vs 1.05 million); guides again saved little (13.0%). Over v26–v28 (480 fact questions on 96 new pages), adaptive answered 473 and full Markdown 475.

### Multi-page compound questions (coverage and `read_pages`)

Real-world feedback (an n8n user, 2026-12-20): docs answers often span pages, for example the setup on a getting-started page and the limits on a separate limits page, so a top-1 read can answer half the question and look complete. Two changes followed. Read receipts carry the coverage signal above, and `read_pages` reads up to three candidates and stops as soon as every aspect is covered.

`multipage-cases.json` holds 16 compound questions over 41 public docs pages (Cloudflare Workers, R2, D1, KV, Queues and Durable Objects; GitHub REST and Actions; Stripe; AWS Lambda; Vercel; Supabase; Docker Hub; Slack; Anthropic; Netlify). Each case lists 2–3 candidate URLs and one regex per fact the question asks for. One case (Netlify) asks for a limit that none of its pages states. `npm run eval:multipage -- freeze` stores the pages under `tmp/` (not committed), and `npm run eval:multipage -- run` replays them offline without any model call. A fact counts as found when its regex matches the text the tool sent. No page was blocked when frozen on 2026-12-21. Three fact regexes were narrowed after the first run, because they also matched passing mentions on other pages; the case file's note records each change.

| | top-1 (`maxPages: 1`) | `read_pages` (`maxPages: 3`) |
|---|---|---|
| facts found (of 35) | 15 | 31 |
| missing facts flagged in `uncoveredAspects` | 18 of 21 | 2 of 5 |
| aspects flagged missing although the fact was sent | 0 | 0 |
| pages read | 16 | 33 |
| tokens sent | 35,602 | 71,307 |

Reading every candidate in full would send 143,559 tokens, so `maxPages: 3` sent 49.7% of that. It read 2.1 pages per case on average. Of the facts still missing after three pages, two were flagged: GitHub's personal rate limit (the page has it, but the selected sections left it out) and the Netlify limit that no page states. Three were not. "How do I push an image" is not recognised as a setup question, so Docker Hub's push command was never asked for as an aspect. On the Slack webhooks page, step 4 counted as setup evidence although the selected sections left out step 1 ("Create a Slack app"). On the Anthropic API overview, a list line about the Messages API counted as limits evidence, so the second page with the RPM figure was not read. This measures fact recall in the payload, not answer accuracy; no model answered these questions.

**Cost on single-page reads.** `npm run eval:coverage-overhead` replays the 576 questions of the v26–v28 developer-docs holdouts through `read_adaptive`. 86 questions name an aspect and get a `coverage` field (about 19 tokens each, at most 21), 0.09% of all tokens sent. On pages under 2,000 Markdown tokens the share is 0.17% (7 of 42 questions). Coverage is added after the full-page or sections decision, so no payload changed otherwise. 29 reads were marked partial. For 27 of them the reference answer says the page lacks the answer.

### Text-only image handling

The analyzer now omits image URLs/embeds by default, while retaining descriptive alt text and captions; `includeImageLinks: true` opts back in. This project fetches HTML only and never downloads or submits image pixels, so these are metadata savings—not savings from visual tokens. Raw HTML token counts and bucket decomposition still use the original fetched HTML.

| Replay | Pages with images | Image elements | Full Markdown tokens | MCP round-trip tokens | Exact authored evidence quotes |
|---|---:|---:|---:|---:|---:|
| Fresh, seven-page source-checked sample | 6/7 | 56 | 37,234 → 35,763 (−4.0%) | 108,166 → 105,945 (−2.1%) | 35/35 before and after |
| Previously consumed 125-question replay | 10/25 | 46 | 98,510 → 97,479 (−1.0%) | 317,520 → 315,171 (−0.7%) | 100/100 full Markdown before and after; 97/100 selected results |

No page became partial and no authored quote disappeared. These checks test exact quote presence, not semantic answer correctness; the 125-question replay is consumed and is not fresh validation. The modest savings are expected because the MCP does not transmit image bytes.

Two retrieval expansions were tested against the same consumed questions: splitting multi-part questions into extra focused searches increased MCP transport from 315,171 to 321,074 tokens (+1.9%), while returning six sections instead of five raised it to 355,238 (+12.7%). Neither recovered any of the three selected-result quote misses (97/100 remained 97/100); on the fresh sample both policies also added cost without improving its already-complete 35/35 quote retention. Automatic follow-up-query splitting is not retained; `maxSections` remains an explicit override, with the default at five.

## 7. Competition alignment

| Requirement | How this repo answers it |
|---|---|
| Built with the **AWS Agent Toolkit `amplify` skill** | The Amplify app (week 2) is generated and deployed through the skill; the session log is kept as evidence, redacted, under `docs/evidence/` |
| **Amplify free-tier public URL**, reachable without login, for the whole judging period | Static X-Ray simulator on Amplify Hosting; analysis runs in the browser |
| **New, unpublished project** | New repository, started 2026-12-15 |
| **Public GitHub repo + README** | This repository |
| **Demo video < 3 min** and **500+ word English article** (problem, aha moment, lessons, running cost) | Week 4 deliverables, tracked in [`docs/roadmap.md`](docs/roadmap.md) |

## 8. License

TBD — decided before submission.

---

## 한국어 요약

**Token X-Ray & 2-Step Section-Selective MCP** — 개발자와 코딩 에이전트를 위한 문서 읽기 MCP 서버입니다. 에이전트가 API 문서·가이드·도움말에서 사실을 찾을 때 페이지 전체 대신 질문에 맞는 섹션만 보내고, 토큰이 어디서 쓰였는지 영수증으로 보여 줍니다.

- **측정 결과(v19–v25 블라인드 홀드아웃)**: 개발자 문서의 사실 찾기 질문 420개에서 정답률 96.4%(전체 페이지 97.9%), 토큰 55.8% 절감. 요약과 "N번째 항목" 질문은 전체 페이지를 보내 정확도를 지키고, "N번째 섹션 제목" 질문은 가장 약한 부분(87.1% 대 95.7%)입니다.

- **문제**: 실제 웹페이지는 스크립트·네비·광고가 전체의 85~94%. 기존 마크다운 변환기(Jina·Readability 등)는 본문을 통째로 넘기기 때문에, 에이전트는 필요 없는 문단까지 토큰을 쓰고 정작 뒤쪽에 있는 표·결론은 놓칩니다.
- **해결**: ① `inspect_outline(url)`로 **목차와 섹션별 토큰 수만 ~150토큰**으로 먼저 받고 → ② `read_sections(url, ids)`로 **필요한 조각만** 받습니다. 매 호출마다 `receipt`(원본 대비·전체 마크다운 대비 절감률, 예상 비용 절감액)가 함께 나옵니다.
- **검증**: AWS Amplify에 **로그인 없이 바로 써보는 웹 X-Ray 시뮬레이터**를 배포해, Raw HTML vs 기존 마크다운 vs 2단계 추출의 토큰·비용 차이를 눈으로 비교합니다(브라우저에서 계산 → 서버비 $0).
- **현재 상태**: 코어 분석 엔진, MCP 서버, 픽스처 테스트, 49개 실전 URL 벤치마크 스크립트가 구현됐으며 `npm test`와 `npm run benchmark`로 검증할 수 있습니다.
- **추가 기능**: `read_relevant`는 "두 번째 항목", "마지막 섹션" 같은 위치 질문과 요약 질문을 감지합니다. `rank_pages`는 검색 결과 후보 URL을 본문 기준으로 다시 순위를 매깁니다(1위 적중률 95.0%, 페이지 전체 단어 일치 87.5%). 선택 설치하는 Playwright로 JS 렌더링 페이지와 차단 페이지를 읽고, `TOKEN_XRAY_AUTH_FILE`로 지정한 호스트에만 로그인 정보를 보냅니다.
- **여러 페이지에 걸친 질문**: "설정은 어떻게 하고 한도는 얼마인가요?"처럼 여러 측면(setup·auth·limits·pricing·prerequisites·compatibility·errors)을 묻는 질문이면, 읽기 영수증에 `coverage`(답한 측면·빠진 측면·`partial`)가 붙습니다. `read_pages`는 후보 페이지를 순위대로 최대 3개까지(기본 1개) 읽고, 모든 측면이 채워지면 멈춥니다. 공개 문서 41페이지·16개 질문 오프라인 평가에서 찾은 사실이 1페이지 15/35 → 3페이지 31/35였고, 보낸 토큰은 후보 전체 143,559의 50%였습니다.
- **위치·요약 정책**: 위치 항목은 페이지 전체를 읽고, 전체 요약은 참고문헌·외부 링크를 제외한 본문 전체를 읽습니다. 출처를 요청하면 참고문헌을 포함한 전체 Markdown을 반환합니다. 자동 감지가 놓치는 요약 질문은 `intent: "summary"`로 지정할 수 있습니다.
- **잘라 읽기 비교(v9 125문항)**: 앞 5,000자만 읽으면 67개, 20,000자는 102개, 적응형 클라이언트는 123개를 맞혔습니다. 적응형은 20,000자 방식보다 토큰도 26% 적게 썼습니다.
