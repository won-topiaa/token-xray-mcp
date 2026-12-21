# Launch posts and listings

Ready-to-paste posts for each channel. English channels link to `?lang=en`, so the site opens in English
whatever the reader's browser language (the choice then sticks on the next pages).

Facts used below (keep them in step with the site):

- 96 developer docs pages the system had never seen: 473 / 480 questions answered from Token X-Ray's read,
  475 / 480 from the full page. Questions written and judged blind by separate models.
- Last holdout (v28, 32 new pages): 51.9% fewer tokens, no question lost.
- Savings by page type: help centers 61%, API references 47%. Pages over 40k tokens: 76%.
- Limits: public pages only, static HTML (no JavaScript rendering), 120 requests a minute per address.
- Only counts are kept (no URLs, no questions).

## Where it can go, and what each needs

| Channel | Public repo needed? | Status |
|---|---|---|
| Official MCP Registry (feeds GitHub's MCP Registry and other directories) | No: remote-only entry under `io.github.won-topiaa` | **published 2026-12-19**: `io.github.won-topiaa/token-xray` 1.0.0, active. A new version needs a higher `version` in `server.json` |
| Dify GitHub Discussions, Show and tell | No | **posted 2026-12-19**: https://github.com/langgenius/dify/discussions/48918; second post (rank_pages → read_adaptive pattern, `ref=dify`) **2026-12-21**: https://github.com/langgenius/dify/discussions/49031 |
| Flowise GitHub Discussions, Show and tell | No | GitHub refuses new discussions from outside accounts (FORBIDDEN, every category): post in their Discord instead |
| n8n community forum, "Built with n8n" | No | **posted 2026-12-19**: https://community.n8n.io/t/cut-tokens-when-your-ai-agent-reads-docs-token-x-ray-mcp-server-one-url-no-auth/338056; second post (docs Q&A agent pattern, `ref=n8n`) **2026-12-21**: https://community.n8n.io/t/docs-q-a-agent-pattern-rank-candidate-pages-then-read-only-the-section-that-answers-mcp-client-tool-no-auth/338621 |
| Hacker News, Show HN | No | new accounts are blocked from Show HN for now ("temporarily restricting Show HNs"): post later from an account with some history |
| Reddit r/mcp, r/ClaudeAI | No | the user's own agent posts it (prompt given 2026-12-19) |
| GeekNews (news.hada.io), Show GN | No | posting opens a week after sign-up (account made 2026-12-19), and the site bans posts written or submitted by AI agents: **the user posts it by hand** |
| Disquiet (disquiet.io) maker log | No | product page https://disquiet.io/products/token-x-ray **submitted for approval 2026-12-19**; posts open once it is approved, then post the maker log below |
| Product Hunt | No | later: a launch needs images and a set day |
| Glama | **Yes**: builds the server from a public GitHub repo | wait until the repo is public |
| mcp.so | **Yes**: listing is a line in their README that links a GitHub repo | wait |
| awesome-mcp-servers lists | **Yes** in practice: entries link a repo | wait |
| Smithery | No longer takes submissions: since 2026-10-31 it is a curated directory | skip |

Before making the repo public: move the `holdout-v2x-data` branches (raw third-party pages) out, check for secrets,
and add a license.

---

## Source links (?ref=)

Every post links with its own `ref`, so /dashboard ("By source") shows which channel brought visits and reads.
Allowed names (src/web/usage.ts): registry, dify, n8n, flowise, disquiet, geeknews, hn, reddit, discord, x,
glama, mcpso, github; anything else counts as `other`. The MCP address carries it too (`/mcp?ref=reddit`);
in a shell command, quote that address (zsh treats `?` as a pattern).
The Dify and n8n posts went up before this and use plain links.

## Show HN (English)

**Title** (78 chars): `Show HN: Token X-Ray – an MCP server that reads only the docs section you need`

**URL**: `https://token-xray.amplify.app/?lang=en&ref=hn`

**Text** (first comment):

> When a coding agent reads a docs page, it usually takes in the whole thing: nav, sidebars, every section.
> Token X-Ray is a remote MCP server that gives the agent an outline first, then only the sections that answer
> its question.
>
> On 96 developer docs pages it had never seen, an answering model got 473 of 480 questions right from what
> Token X-Ray sent, and 475 of 480 from the full page. In the last test it sent 52% fewer tokens with no answer
> lost. The saving is largest on help centers (61%) and long API references (47%; 76% on pages over 40k tokens).
>
> It is one URL (https://token-xray.amplify.app/mcp?ref=hn), no install and no account, and works in Claude Code,
> Cursor, Dify, n8n, Flowise and other MCP clients. Each answer ends with one line such as
> "Token X-Ray: 5,400 → 1,103 tokens (−80%)", so you can see what a read saved.
>
> Limits: public pages only, static HTML (pages drawn by JavaScript come back thin), 120 requests a minute.
> It keeps counts only, not URLs or questions.
>
> The home page lets you try it on any docs URL without connecting anything. I'd love to hear where it gets
> the wrong section.

## Reddit r/mcp (English)

**Title**: `Remote MCP server that hands your agent only the docs sections it needs (−52% tokens, same answers)`

> I built Token X-Ray, a remote MCP server for reading documentation. Instead of dumping a whole page into
> context, the agent gets an outline, then only the sections that answer its question.
>
> **Connect** (no install, no account): `https://token-xray.amplify.app/mcp?ref=reddit`
> Setup for Claude Code, Cursor, Dify, n8n and Flowise: https://token-xray.amplify.app/connect?lang=en&ref=reddit
>
> **Does it lose answers?** On 96 unseen developer docs pages: 473/480 correct from Token X-Ray's read vs
> 475/480 from the full page. Last test: 52% fewer tokens, zero answers lost.
>
> **Where it helps most:** help centers (−61%), API references (−47%), anything over 40k tokens (−76%).
> Short pages barely change.
>
> **Tools:** `inspect_outline`, `read_adaptive`, `read_sections`, `read_relevant`, `rank_pages`.
> The server is stateless, so it works with clients that don't keep sessions.
>
> Limits: public static HTML only, 120 req/min. Free while in beta. Feedback welcome, especially pages
> where it picks the wrong section.

## Reddit r/ClaudeAI (English; use the "Built with Claude" flair if the sub asks for one)

**Title**: `Made an MCP server so Claude Code reads one docs section instead of the whole page`

> Claude Code's web fetch pulls in the whole page. Token X-Ray, a remote MCP server, gives Claude an outline
> first and then only the sections that answer the question.
>
> `claude mcp add --transport http token-xray "https://token-xray.amplify.app/mcp?ref=reddit"`
>
> Then ask as usual, e.g. "Read https://nodejs.org/api/path.html with token-xray and tell me what
> path.extname returns." The reply ends with one line like `Token X-Ray: 5,400 → 1,103 tokens (−80%)`.
>
> Tested on 96 unseen docs pages: 473/480 answers right vs 475/480 from the full page; 52% fewer tokens in the
> last run with no answer lost. Biggest wins on help centers and long API references.
>
> Free beta, no account. Try it in the browser first: https://token-xray.amplify.app/?lang=en&ref=reddit

## Dify GitHub Discussions, Show and tell (English)

**Title**: `Token X-Ray: a remote MCP server that lets Dify agents read only the help-center section they need`

> If your Dify agent answers from help-center or API docs pages, it usually reads each page whole.
> Token X-Ray is a remote MCP server that returns an outline first, then only the sections that answer the
> question.
>
> **Add it to Dify**: Tools → MCP → Add MCP Server (HTTP)
> - Server URL: `https://token-xray.amplify.app/mcp`
> - Name: Token X-Ray, Server ID: `token-xray`
> - No auth, no account. The server is stateless.
>
> Then give your agent an instruction such as "Before answering, read the relevant help-center page with
> token-xray's `read_adaptive`."
>
> Measured on 96 unseen docs pages: 473/480 answers correct from the trimmed read vs 475/480 from the full
> page. Help-center pages came out 61% smaller, API references 47%.
>
> Limits: public static HTML pages only, 120 requests a minute per address. Free during the beta.
> Setup guide: https://token-xray.amplify.app/connect?lang=en
>
> Happy to hear how it does on your own docs.

## Flowise GitHub Discussions, Show and tell (English)

**Title**: `Token X-Ray: remote MCP server for Flowise agents that read docs pages (outline first, only the needed sections)`

> Token X-Ray is a remote MCP server for agents that read documentation or help-center pages. It returns an
> outline first, then only the sections that answer the question, instead of the whole page.
>
> **Add it to Flowise**: add a Custom MCP tool to your agent and use this MCP server config:
>
> ```json
> { "url": "https://token-xray.amplify.app/mcp?ref=flowise" }
> ```
>
> No auth, no account, stateless.
>
> On 96 unseen developer docs pages: 473/480 answers correct from Token X-Ray's read vs 475/480 from the full
> page; help centers 61% fewer tokens, API references 47%.
>
> Limits: public static HTML only, 120 requests a minute. Free during the beta.
> Setup guide: https://token-xray.amplify.app/connect?lang=en&ref=flowise

## n8n community forum, Built with n8n (English)

**Title**: `Cut tokens when your AI Agent reads docs: Token X-Ray MCP server (one URL, no auth)`

> For AI Agent workflows that answer from documentation or help-center pages: Token X-Ray is a remote MCP
> server that hands the agent an outline first, then only the sections that answer the question.
>
> **Setup**: AI Agent node → add an MCP Client Tool → transport HTTP Streamable →
> endpoint `https://token-xray.amplify.app/mcp` → authentication None.
> The server keeps no sessions, so each call stands on its own (no "session not found" errors).
>
> 96 unseen docs pages: 473/480 answers right vs 475/480 from the full page. Help centers −61% tokens,
> API references −47%.
>
> Limits: public static HTML only, 120 requests a minute. Free during the beta.
> Guide: https://token-xray.amplify.app/connect?lang=en

## GeekNews, Show GN (한국어)

**제목**: `Show GN: Token X-Ray – 문서에서 필요한 부분만 AI 에이전트에게 주는 MCP 서버`

**URL**: `https://token-xray.amplify.app/?ref=geeknews`

**본문**:

> AI 에이전트가 개발 문서를 읽을 때는 메뉴, 사이드바, 모든 섹션을 포함한 페이지 전체를 읽습니다.
> Token X-Ray는 먼저 목차를 보여 주고, 질문에 답이 있는 섹션만 골라서 넘겨주는 원격 MCP 서버입니다.
>
> - 처음 보는 개발 문서 96개로 시험했습니다. 정답은 Token X-Ray로 읽었을 때 480문제 중 473개, 페이지 전체를 읽었을 때 475개였습니다.
> - 마지막 시험에서는 토큰을 52% 덜 쓰면서 틀린 답이 하나도 늘지 않았습니다.
> - 도움말 센터는 61%, API 문서는 47%, 4만 토큰이 넘는 긴 문서는 76% 줄었습니다.
> - 설치·가입 없이 주소 하나(`https://token-xray.amplify.app/mcp?ref=geeknews`)로 Claude Code, Cursor, Dify, n8n, Flowise에서 쓸 수 있습니다.
> - 답변 끝에 "Token X-Ray: 5,400 → 1,103 tokens (−80%)"처럼 얼마나 아꼈는지 한 줄로 나옵니다.
> - 한계: 공개된 정적 HTML만 읽습니다(JavaScript로 그리는 페이지는 내용이 적게 나옴). 1분에 120번까지 요청할 수 있습니다.
> - 사용량은 숫자만 모으며, 어떤 주소나 질문을 넣었는지는 저장하지 않습니다.
>
> 홈페이지에서 연결 없이 아무 문서 주소나 넣어 바로 시험해 볼 수 있습니다. 엉뚱한 섹션을 고르는 페이지가 있으면 알려 주세요.

## 디스콰이엇 메이커로그 (한국어)

**제목**: `AI 에이전트가 문서를 통째로 읽지 않게 하는 MCP 서버를 공개했습니다`

> AI 에이전트에게 개발 문서를 읽히면 필요한 건 한 섹션인데 페이지 전체를 읽습니다. 그만큼 토큰이 들고, 컨텍스트도 빨리 찹니다.
>
> 그래서 Token X-Ray를 만들었습니다. 에이전트에게 목차를 먼저 보여 주고, 질문에 답이 있는 섹션만 넘겨줍니다.
>
> **결과**
> - 처음 보는 개발 문서 96개에서 정답 473/480. 페이지 전체를 읽었을 때는 475/480이었습니다.
> - 마지막 시험에서는 토큰을 52% 덜 쓰면서 틀린 답이 늘지 않았습니다.
> - 고객지원 도움말 센터는 61%, API 문서는 47% 줄었습니다.
>
> **누구에게 맞나요**
> - Claude Code, Cursor로 개발 문서를 자주 읽는 개발자
> - Dify, n8n, Flowise로 고객지원 봇이나 문서 Q&A 봇을 만드는 팀
>
> 설치나 가입 없이 주소 하나로 연결합니다. 베타 기간에는 무료입니다.
> https://token-xray.amplify.app/connect?ref=disquiet

---

## GitHub projects worth a note (do not open issues)

Opening issues in other projects to promote a tool reads as spam and can get an account flagged. Use their
Discussions ("Show and tell" or integrations) where they have one, or a short comment on an existing thread
that asks for exactly this (token use when reading web pages).

| Project | Why it fits | Where |
|---|---|---|
| jordan-gibbs/hyperresearch | Turns Claude Code into a deep-research agent: reads many pages through Claude Code | Discussions, if enabled |
| assafelovic/gpt-researcher | Research agent with MCP support; reads many web pages a run | Discussions / Discord |
| langchain-ai/open_deep_research | Deep research with configurable MCP servers | Discussions |
| LearningCircuit/local-deep-research | Local research agent; token budget matters most on local models | Discussions |
| bytedance/deer-flow | Long-horizon agent harness with MCP servers | Discussions |
| arc53/DocsGPT | Docs assistants and agent builder | Discussions / Discord |
| chatwoot/chatwoot | Support desk whose AI agent answers from help-center articles | Discussions |

Also note **headroomlabs-ai/headroom** (≈82k stars): it compresses tool outputs, logs and RAG chunks before they
reach the model ("20% fewer tokens"). It is the nearest well-known alternative; Token X-Ray's difference is that
it picks the sections that answer a question from a docs page, and measures answers kept.

## Feedback from the posts (and what we said we would do)

- **2026-12-21, n8n topic 338621, Ricart_Juncadella**: ask how to set up a feature *and* its limits, with the
  limits on a separate page. Reading only the top-ranked page gives a good setup guide and misses the
  constraint. Suggested: read the next ranked page while part of the question is unanswered, capped at 3.
  Our reply (post #3) promised, with no date: (1) add this scenario to the evaluation cases, (2) look into a
  multi-page fallback (next ranked result while something is unanswered, max 3 pages), (3) a clearer signal
  in the receipt when part of the question is not covered by the returned sections.
  **Delivered 2026-12-21** (e149abd, 5a996e3, 7e3f6ef, production): all three. Follow-up reply to Ricart posted as
  post #4 (https://community.n8n.io/t/338621/4) with the eval numbers (top-1 15/35 facts, maxPages 3 31/35,
  71k vs 144k tokens) and the n8n system-message line for read_pages.
