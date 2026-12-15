# Token X-Ray & 2-Step Section-Selective MCP

**See where a web page burns your AI agent's tokens — then let the agent read only the sections it actually needs.**

An entry for [AWS Amplify Your Ideas](https://builder.aws.com/build/hackathons/f6996585-e410-3e91-911c-cffaf779e7ae/amplify-your-ideas) (deadline **2027-01-16 16:59 KST**).

- Target categories: **`#commercial-potential`** (primary) · **`#workplace-efficiency`**
- One-line pitch: *A Token X-Ray for the open web + an MCP server that hands an agent an outline first (~150 tokens) and only the sections it asks for afterwards, with a savings receipt on every call.*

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
| `chrome_nav` | `<nav>`, `<header>`, `<footer>`, `<aside>`, cookie banners, link-dense menus |
| `ads_recommendations` | Ad slots, "related posts", "customers also bought", promo blocks |
| `main_content` | The body a human would actually read, converted to Markdown |

The X-Ray is the *hook*: "this product page is 84,000 tokens, and only 4,300 of them are the product you are looking at" is a sentence anyone can check in ten seconds.

### (b) 2-Step Section-Selective MCP — an outline first, sections on demand
Instead of one `fetch(url)` that returns everything, the MCP server exposes two tools:

1. `inspect_outline(url)` → page title, raw / full-Markdown token counts, and a section list with `id`, `heading`, `token_count` and a short preview. **Budget: ~150 tokens.** The agent now knows what is on the page and what each part costs *before* it spends anything.
2. `read_sections(url, section_ids, mode)` → only the requested sections, as clean Markdown or compact JSON, **plus a `receipt`**: `rawTokens`, `fullMarkdownTokens`, `deliveredTokens`, `savedVsRawPct`, `savedVsMarkdownPct`, `estUsdSaved`.

So the difference from every "URL → Markdown" tool is not a better extractor; it is **who decides how much of the page to buy**. Today the tool decides (everything). Here the agent decides, with a price list in hand.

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

- **Is**: a token accounting + selective-reading layer for agents that browse (research agents, coding agents reading docs, procurement/price checks, compliance review).
- **Is**: self-hostable (`npx`), and usable as a remote MCP endpoint from the Amplify deployment.
- **Is not**: a JS-rendering headless browser (v1 is static HTML; JS-heavy SPAs are flagged as `partial`, not silently emptied).
- **Is not**: an LLM summarizer. No model is in the path; the savings are structural, measurable and reproducible.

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

**Week 0 — planning documents only (2026-12-15).** No source yet: the stage-1 implementation (`src/core/analyzer.ts`, `src/mcp/server.ts`, `scripts/benchmark.ts`) starts 2026-12-16 and is scaffolded from [`docs/stage1-claude-prompt.md`](docs/stage1-claude-prompt.md). Numbers in this README are citations from public benchmarks, **not** our own measurements; our own 50-URL benchmark table will replace them when it exists.

## 6. How we will measure it

`scripts/benchmark.ts` runs 30–50 real URLs across four families (technical docs: MDN / AWS Docs / React Docs; news: Reuters, BBC; product & review pages incl. saved e-commerce snapshots; finance & disclosure pages) and records, per URL:

| Metric | Meaning |
|---|---|
| `rawTokens` | tokens of the raw HTML (`o200k_base`) |
| `fullMarkdownTokens` | tokens after Defuddle/Readability → Turndown |
| `twoStepTokens` | `inspect_outline` + `read_sections` for the 1–2 sections containing the answer |
| `bodyRetention` | share of reference body text preserved by the two-step path |

Targets to beat, in order of importance: **no answer loss** (retention ≥ 0.99 on a hand-labeled sample) before **any** savings claim. Savings quoted without a retention figure are not a result.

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

**Token X-Ray & 2-Step Section-Selective MCP** — AI 에이전트가 웹페이지를 읽을 때 어디서 토큰이 낭비되는지 해부하고, 필요한 섹션만 떼어 오게 만드는 MCP 서버입니다.

- **문제**: 실제 웹페이지는 스크립트·네비·광고가 전체의 85~94%. 기존 마크다운 변환기(Jina·Readability 등)는 본문을 통째로 넘기기 때문에, 에이전트는 필요 없는 문단까지 토큰을 쓰고 정작 뒤쪽에 있는 표·결론은 놓칩니다.
- **해결**: ① `inspect_outline(url)`로 **목차와 섹션별 토큰 수만 ~150토큰**으로 먼저 받고 → ② `read_sections(url, ids)`로 **필요한 조각만** 받습니다. 매 호출마다 `receipt`(원본 대비·전체 마크다운 대비 절감률, 예상 비용 절감액)가 함께 나옵니다.
- **검증**: AWS Amplify에 **로그인 없이 바로 써보는 웹 X-Ray 시뮬레이터**를 배포해, Raw HTML vs 기존 마크다운 vs 2단계 추출의 토큰·비용 차이를 눈으로 비교합니다(브라우저에서 계산 → 서버비 $0).
- **현재 상태**: 2026-12-15 기획·아키텍처·일정 문서만 있는 상태이며, 코드는 12/16부터 1주차에 구현합니다.
