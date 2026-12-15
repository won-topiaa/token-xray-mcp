# Architecture

> Scope: how a page is decomposed (Token X-Ray), how it is cut into sections, how the 2-step MCP protocol is shaped, how this differs from existing tools, and how the AWS Amplify deployment fits together.
> Written 2026-12-15, before implementation. Where a number is a target rather than a measurement, it is marked **target**.

---

## 1. Pipeline

```
URL ──fetch(static HTML)──▶ normalize ──▶ 4-bucket decomposition ──▶ main_content
                                                                        │
                                                       section splitting (H1–H3 + <table>)
                                                                        │
                                                          outline  ◀────┤
                                                                        └──▶ section bodies
```

1. **Fetch** — server-side `fetch` with a browser-like UA, 10 s timeout, size cap, redirect chain logged. No headless browser in v1.
2. **Normalize** — parse with `linkedom`/`jsdom`, strip comments, collapse whitespace, resolve nothing (relative links stay as-is in v1).
3. **Decompose** — assign every top-level block to one of four buckets (below). Buckets are **disjoint and exhaustive**: the four token counts add up to the raw token count, so the X-Ray bar chart is a real partition, not a sample.
4. **Extract** — convert cleaned main landmarks and accompanying notes (or the cleaned body) with Turndown; independent Readability extraction is the benchmark comparator.
5. **Split** — cut the extracted Markdown by heading structure and tables into sections with stable IDs.
6. **Serve** — `inspect_outline` returns the outline; `read_sections` returns the requested bodies plus a receipt.

Tokenizer: `js-tiktoken` with `o200k_base` throughout, so every number in the product is comparable to the benchmark and to the receipt. Claude/Gemini tokenize differently; the tokenizer name is always displayed (see §7).

## 2. The four buckets

| Bucket | Rule (precedence order) | Examples |
|---|---|---|
| `scripts_styles` | tag in `script, style, noscript, template, svg, link[rel=stylesheet]` or `script[type=application/ld+json]`; inline `style="…"` attributes | bundles, GTM, JSON-LD, icon sprites |
| `chrome_nav` | nearest landmark ancestor is `nav, header, footer, aside`; or block whose link-text ratio > 60 % and text length < 400 chars (menu, breadcrumb, cookie banner, share bar, pagination) | "Skip to content", megamenu, footer link farms |
| `ads_recommendations` | container matches known ad/recommendation patterns: `[class*="ad-"]`, `[id*="ad_"]`, `[data-ad]`, `[aria-label*="sponsor"]`, `aside[class*="related"]`, "customers also bought", "you may also like", "more from" headings | sponsored slots, related-product carousels |
| `main_content` | everything else, after the three above are removed | the article/spec/table body |

Rules that keep the partition honest:

- **Container-level, not text-level.** A `<div>` goes wholesale into one bucket, so token counts are attributable rather than blended.
- **Never delete `main_content` on a heuristic.** Chromium-style "readability score" pruning is used only to rank candidates *inside* `main_content`, not to move blocks into noise buckets. A page where `main_content` < 3 % of raw tokens is flagged `suspect` and surfaced in the X-Ray, not silently returned as empty.
- **Every bucket carries evidence**: how many blocks, which selectors matched. The receipt's `reason` field cites them, so a reviewer can check the X-Ray rather than trust it.

Structural output:

```ts
type Bucket = 'scripts_styles' | 'chrome_nav' | 'ads_recommendations' | 'main_content';

interface BucketReport {
  bucket: Bucket;
  tokens: number;
  pctOfRaw: number;
  blocks: number;
  sampleSelectors: string[]; // up to 5, for the UI tooltip
}

interface XRayReport {
  url: string;
  title: string;
  rawTokens: number;
  buckets: BucketReport[];        // sums to rawTokens
  markdownTokens: number;         // full main_content after Turndown
  sections: SectionOutline[];     // see below
  partial: boolean;               // body was client-rendered / extraction suspected
  fetchedAt: string;
}

interface SectionOutline {
  id: string;                     // "s3", "s3-1", "tbl-2" — stable for this snapshot
  level: 1 | 2 | 3 | 0;           // 0 = standalone table
  heading: string;
  tokenCount: number;
  preview: string;                // ≤ 200 chars, first paragraph only
}
```

## 3. Section splitting

- **Cut points**: H1, H2, H3, and every `<table>` / "spec list" block that is longer than 120 tokens. Lower headings (H4–H6) stay inside their parent section; the outline prints them as indented lines with token counts but they are not separately addressable in v1.
- **Pre-section content** (text before the first heading) becomes `s0` ("Summary / Intro") so nothing is unreadable.
- **Long sections**: a section over 1,200 tokens is split at paragraph boundaries into `s3.a`, `s3.b`, … so `read_sections` never forces a big purchase to get a small answer. The outline shows the split parts with their own counts.
- **ID stability**: `id = stableHash(headingText) ^ indexWithinParent`, rendered as a short base36 string. Same URL + same snapshot ⇒ same IDs, so an agent can cache and re-request. A changed page may renumber; the receipt includes `snapshotHash` so the agent can tell.
- **Tables** are kept as Markdown tables (not flattened), because in product/spec/finance pages the table *is* the answer.

## 4. The 2-step MCP protocol

Server: `@modelcontextprotocol/sdk`, stdio transport for `npx token-xray-mcp`, plus an HTTP/SSE transport for the remote endpoint used by the Amplify deployment.

### `inspect_outline`

| | |
|---|---|
| Input | `{ url, offset?, query?, maxSections?, snapshotHash? }` |
| Output | `{ title, rawTokens, markdownTokens, sections: [{ id, heading, tokenCount }], partial, totalSections, matchedSections, nextOffset, snapshotHash }` |
| Budget | target ~150 serialized text tokens by default; always return one match even if metadata and heading exceed the target |
| Cost | one fetch + parse; no model |

The outline omits previews. Continue with the same query and `nextOffset` until it is null; repeat `snapshotHash` to pin the document. An explicit `maxSections` overrides the soft token budget.

### `read_sections`

| | |
|---|---|
| Input | `{ url, sectionIds, mode?: 'markdown' \| 'json', snapshotHash? }` |
| Output | compact JSON text with `sections` (joined Markdown string or section objects) and `receipt`; MCP `_meta.responseTextTokens` counts the complete text |
| Guard | refuses selections above 8,000 actual content tokens; never substitutes the full body |

```ts
interface Receipt {
  url: string;
  snapshotHash: string;
  rawTokens: number;
  fullMarkdownTokens: number;
  deliveredTokens: number;      // includes the receipt's own tokens? no — content only
  savedVsRawPct: number;
  savedVsMarkdownPct: number;
  estUsdSaved: number;          // (fullMarkdownTokens - deliveredTokens) * pricePerToken
  model: string;                // pricing profile used, e.g. "gpt-4o-input"
  reason: string;               // "3 of 41 sections requested; chrome 71 %, scripts 12 %"
}
```

`estUsdSaved` uses a **configurable pricing table** (`config/pricing.json`), never a hard-coded rate in logic, and always states which model priced it. The receipt exists for three audiences at once: the agent (to decide whether to read more), the dashboard (cumulative savings), and the judges (to check the arithmetic).

### Error and edge behaviour

| Situation | Behaviour |
|---|---|
| Page not reachable / non-200 | MCP error with status; never an empty success |
| JS-rendered page | `partial: true`, outline from whatever is in the HTML, explicit note in `receipt.reason` |
| Unknown `sectionIds` | reject the entire selection, including mixed known/unknown IDs |
| Paywall / login wall | `partial: true` plus detected wall markers, no bypass attempt |
| Very large page (> 5 MB HTML) | truncate at cap, `partial: true` |

## 5. Differentiation

Honest reading of the field (verified 2026-12-15 from each project's own docs):

| Tool | What it does well | Where it stops |
|---|---|---|
| **AgentFetch MCP** | `fetch_url` → clean Markdown + token count + cache; `estimate_tokens` *before* fetching; routes to Trafilatura / Jina / Firecrawl / pypdf. Commercially hosted, per-call pricing. | Token *budget* is a single number (`max_tokens`) applied to a whole blob; no section-level selection, so a 2,000-token budget can cut off the table at the bottom. Hosted service ⇒ cost per call, external dependency. |
| **Lean Reader** | MCP + library, per-call **savings receipt**, open benchmark: ~29 % fewer tokens than Readability at the median, ~8.7× vs raw HTML. | One `lean_read(url)` returns the whole body (minimized). No outline-first step; the agent cannot say "just §3". Static-only v1 (same limit as us, stated openly). |
| **Defuddle MCP (fetch server)** | Drop-in replacement for the Readability fetch server; good extraction, metadata, `start_index` / `max_length` pagination. | Pagination is positional, not semantic: you page through a blob until you find the part you need — which is exactly the token waste we remove. |
| **Jina Reader** | `r.jina.ai` prefix, renders JS, widely used, returns Markdown. | Returns nav/reference dumps; no outline, no section addressing, no receipt. Server-side dependency. |
| **Verand / Hydrafetch** (web token counters) | Quick "how many tokens is this page?" utilities. | Counters, not agent tools: no MCP, no section extraction. |

**Our wedge, in one line:** *all of these decide how much of the page to send; Token X-Ray lets the agent decide, using a priced outline — and shows the same arithmetic to a human in the browser.*

Two things we must prove, or the wedge is marketing:

1. **Section-level selection beats blob-level truncation on real tasks** — measured as answer retention at equal token budget (benchmark column `answerAtBudget`).
2. **The outline is cheap enough to be worth it** — the ~150-token outline must cost less than the tokens it saves on the average task (median ≥ 2 sections read).

## 6. AWS Amplify deployment

```
┌───────────────────────────── AWS Amplify ─────────────────────────────┐
│                                                                       │
│  Amplify Hosting (static, free tier)                                  │
│  ├─ /                     X-Ray simulator (no login)                  │
│  │                        · URL or sample → 4-bucket chart            │
│  │                        · raw vs full-Markdown vs 2-step bars       │
│  │                        · $ saved, MCP config JSON "copy"           │
│  └─ /dashboard            cumulative savings (public, aggregate only)  │
│                                                                       │
│  Amplify Functions / API routes                                       │
│  ├─ POST /xray            server-side fetch + decompose (SSRF-guarded) │
│  └─ POST /mcp             remote MCP endpoint (HTTP/SSE) → same engine │
│                                                                       │
│  Data: DynamoDB (or Amplify Data) — aggregate counters only            │
│        { day, calls, rawTokens, deliveredTokens, savedTokens }        │
└───────────────────────────────────────────────────────────────────────┘
        ▲                                   ▲
        │ browser (no account)              │ agent (Claude Code / Cursor)
```

Design decisions and why:

- **The simulator is the main product surface.** Judges must be able to try it without installing anything, and the competition requires a live free-tier URL for the whole judging period. Static hosting + a single analysis function keeps it inside the free tier.
- **Analysis runs twice: in the browser and on the server.** The browser path uses the same TypeScript engine (bundled WASM/JS) so zero-cost demos never depend on a function cold start or an outbound fetch.
  *Caveat to test in week 2:* browsers cannot fetch arbitrary pages cross-origin, so the demo's "paste a URL" path needs the server function (or a saved snapshot). The **sample pages** path stays fully client-side. Plan: samples client-side, arbitrary URL via function with a per-IP limit.
- **Remote MCP endpoint on the same deployment** is what makes this an *Amplify* project rather than a local `npx` toy: an agent points at `https://<app>.amplifyapp.com/mcp` and the same savings receipts feed the public dashboard.
- **Dashboard stores aggregates only** — no URLs, no page content, no IPs. A "cumulative tokens saved" counter is the only durable state, which keeps privacy simple enough to state in one sentence.
- **SSRF guard** on server-side fetch: block private/link-local ranges, non-http(s) schemes, and redirects into them; cap response size and time.

### Evidence for the `amplify` skill requirement

The competition requires proof that the app was built with the AWS Agent Toolkit **`amplify` skill**. Week 2 begins with the skill installed and used for scaffolding and deployment; the Claude Code session log (`~/.claude/projects/**/*.jsonl`) is copied into `docs/evidence/` with secrets redacted (API keys, account IDs, tokens) *before* the first commit that contains it. Do not paste an unredacted session log into a public repository.

## 7. Known gaps / risks

| Risk | Why it matters | Mitigation |
|---|---|---|
| JS-rendered pages (SPAs, GitHub landing pages) | Same limit Lean Reader documents; some judge samples may be SPAs | `partial` flag + samples chosen to be static + optional headless renderer later |
| Tokenizer ≠ Claude/Gemini | Savings percentages shift by model | Always show tokenizer and model; receipt priced by named profile |
| Outline overhead on tiny pages | A 400-token page doesn't need a 150-token outline | Skip outline when `markdownTokens < 600`; return body + receipt in one call |
| Ad/recommendation heuristics are brittle | Over-classification hides real content | Container-level rules + `suspect` flag + retention benchmark gates every claim |
| Competitor ships the same 2-step idea | First-mover claim is weak | Speed + the public benchmark + the web X-Ray (their distribution is dev-only) |

## 8. Cost model (why the demo is $0)

| Component | Cost |
|---|---|
| Browser-side decomposition & receipts | $0 — no API calls |
| Amplify Hosting static hosting | free tier |
| One analysis function (samples pre-computed) | within free tier at demo volume |
| LLM calls | none, by design |

The only paid path would be a future "LLM-ranked section picker"; v1 does not have one. This is a product decision, not just a cost trick: it makes every published number reproducible by a judge.
