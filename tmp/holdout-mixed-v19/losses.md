# v19 혼합 홀드아웃 손실 분석

`results.json`의 `rows`에서 다시 계산한 수치입니다. 정답은 `outcome === "correct"`만 셉니다. 토큰은 `rows[].cost.full`(전체 Markdown 본문)과 `rows[].cost.adaptive`(MCP JSON-RPC 요청+응답)의 합입니다.

- 문항: 180 (유효 179, 무효 1)
- 정답: 전체 Markdown 174 · adaptive 168
- paired 손실 7 · 이득 1
- 토큰: 전체 Markdown 1080864 · adaptive 608376 · 절감 43.7%
- 요청서에 적힌 손실 7 · 이득 1 · 무효 1과 비교: 일치

## 도메인별

| 구분 | 유효 | 전체 Markdown | adaptive | 전체 토큰 | adaptive 토큰 | 절감 |
|---|---:|---:|---:|---:|---:|---:|
| api-docs | 30 | 29 | 30 | 168,408 | 113,504 | 32.6% |
| guides-tutorials | 30 | 29 | 29 | 100,200 | 73,341 | 26.8% |
| encyclopedia | 30 | 30 | 28 | 421,860 | 184,127 | 56.4% |
| engineering-articles | 30 | 30 | 29 | 173,010 | 101,905 | 41.1% |
| public-explainers | 29 | 27 | 26 | 112,200 | 65,858 | 41.3% |
| help-centers | 30 | 29 | 26 | 105,186 | 69,641 | 33.8% |

## 유형별

| 구분 | 유효 | 전체 Markdown | adaptive | 전체 토큰 | adaptive 토큰 | 절감 |
|---|---:|---:|---:|---:|---:|---:|
| lookup | 30 | 30 | 30 | 180,144 | 78,317 | 56.5% |
| multi-fact | 30 | 30 | 29 | 180,144 | 71,495 | 60.3% |
| not-in-source | 30 | 30 | 28 | 180,144 | 67,152 | 62.7% |
| positional-item | 30 | 29 | 29 | 180,144 | 186,531 | -3.5% |
| positional-section | 29 | 26 | 23 | 180,144 | 30,381 | 83.1% |
| summary | 30 | 29 | 29 | 180,144 | 174,500 | 3.1% |

## 대상 문항 (11개)

- 손실(adaptive 오답 + 전체 정답): `encyclopedia-13-positional-section`, `encyclopedia-15-positional-section`, `engineering-articles-19-positional-section`, `public-explainers-23-not-in-source`, `help-centers-26-multi-fact`, `help-centers-26-not-in-source`, `help-centers-27-positional-section`
- 이득(adaptive 정답 + 전체 오답): `api-docs-4-positional-section`
- 무효: `public-explainers-25-positional-section`
- 그 밖의 adaptive 오답 섹션 순서 문항: `guides-tutorials-8-positional-section`, `public-explainers-22-positional-section`

영수증은 평가 당시 저장되지 않았습니다(`prepared.json`의 `pairedCosts`에는 `strategy`만 있음). 그래서 커밋 `23a43c1` 코드로 동결 HTML에서 다시 만들었고, 11개 중 11개는 재생성 본문이 평가에 쓰인 adaptive 프롬프트와 바이트 단위로 같았습니다.

## encyclopedia-13-positional-section

- 분류: 손실
- 도메인: `encyclopedia` · 유형: `positional-section` · 파일: `source-13.json`
- URL: https://mathworld.wolfram.com/FibonacciNumber.html
- adaptive 경로: `sections` · 전체 Markdown과 프롬프트 공유: 아니오 · 토큰 full=26257, adaptive=754

**질문**

> What is the heading of the first second-level section below the page title, and what is that section mainly about?

**정답 루브릭 (`required`)**

- The heading is Further Details.
- The section discusses when Layman permutations are unique and which indices have Fibonacci terms that end in the digits of their own index in decimal and binary.

**전체 Markdown: correct** (답변 ID `c64248f9-3dfd-433b-847b-de78ac0873f3`)
  - judge-a (mai-code-2): **correct** — Correctly identifies the heading as Further Details and covers both unique Layman permutations and the decimal and binary index-ending results.
  - judge-b (kimi-k3): **correct** — Correct heading (Further Details) and accurate description of both topics: Layman permutation uniqueness/floor formula and indices m where F_m ends with the digits of m in decimal and binary.
  - adjudicate (gpt-6.3-astra): **correct** — Correctly identifies Further Details, explains Layman permutation uniqueness, and describes the index-ending property in both radix 10 and radix 2.

**adaptive: partial** (답변 ID `0985ff25-8e7d-45ea-b8fc-8eee4779bad5`)
  - judge-a (mai-code-2): **partial** — Correctly identifies Further Details and discusses Layman-permutation uniqueness and index-ending terms, but does not explicitly identify the decimal and binary treatments or the corresponding index findings.
  - judge-b (kimi-k3): **correct** — Correctly identifies 'Further Details' as the first second-level heading and describes both of its main topics: Layman permutation uniqueness and indices whose Fibonacci terms end in the index digits in radix 10 and 2.
  - adjudicate (gpt-6.3-astra): **partial** — Correctly identifies Further Details and both main topics, but omits that the index-ending property is discussed in both decimal and binary.

**adaptive 영수증** (현재 코드로 동결 HTML에서 재생성. 재생성 본문이 저장된 adaptive 프롬프트와 바이트 단위로 일치)

```json
{
  "rawTokens": 89321,
  "fullMarkdownTokens": 26257,
  "deliveredTokens": 542,
  "savedVsRawPct": 99.39,
  "savedVsMarkdownPct": 97.94,
  "estUsdSaved": 0.064287,
  "model": "gpt-4o-input",
  "partial": false,
  "matchedSections": 1,
  "returnedSections": 1,
  "intent": "positional",
  "position": 1,
  "structure": "section",
  "headingLevel": 2,
  "strategy": "sections",
  "reason": "sections-cost-less"
}
```

**adaptive 응답 본문 첫 3줄** (저장된 프롬프트 기준)

```
Page outline (top-level sections in order): 1. Further Details; 2. In Popular Culture; 3. See also; 4. Explore with Wolfram|Alpha; 5. References; 6. Referenced on Wolfram|Alpha; 7. Cite this as:; 8. Subject classifications
Selected: section 1 of 8, H2 "Further Details".

```

## encyclopedia-15-positional-section

- 분류: 손실
- 도메인: `encyclopedia` · 유형: `positional-section` · 파일: `source-15.json`
- URL: https://encyclopedia.pub/entry/58214
- adaptive 경로: `sections` · 전체 Markdown과 프롬프트 공유: 아니오 · 토큰 full=8875, adaptive=784

**질문**

> What is the heading of the tenth H2 section below the article title, and what is that section’s main point?

**정답 루브릭 (`required`)**

- The heading is “10. Relationship to existing theories.”
- CDA complements existing motivation, intention, and control theories by addressing when an intended action can actually begin.

**전체 Markdown: correct** (답변 ID `705e2826-72fa-4adc-9e65-0dd1287f245f`)
  - judge-a (mai-code-2): **correct** — Correctly identifies the tenth H2 heading and explains that CDA complements existing theories by addressing conversion of motivation into action and the conditions for starting.
  - judge-b (kimi-k3): **correct** — Correct heading and main point, including the elaboration about whether motivation converts into a start, all supported by the source.
  - adjudicate (gpt-6.3-astra): **correct** — Identifies the exact tenth H2 heading and explains that CDA complements existing theories by addressing whether motivation can translate into action initiation.

**adaptive: partial** (답변 ID `ae668f4e-069c-4b0c-857a-50d6835106a3`)
  - judge-a (mai-code-2): **partial** — The heading is correct, but the main-point explanation only says the theories leave a question open and does not identify that question as whether an intended or motivated action can actually begin.
  - judge-b (kimi-k3): **correct** — Correctly identifies the tenth H2 as '10. Relationship to existing theories' and states the main point: CDA complements existing theories by asking the question they leave open.
  - adjudicate (gpt-6.3-astra): **partial** — Identifies the correct heading and complementary relationship, but does not specify the question existing theories leave open: when an intended action can actually begin.

**adaptive 영수증** (현재 코드로 동결 HTML에서 재생성. 재생성 본문이 저장된 adaptive 프롬프트와 바이트 단위로 일치)

```json
{
  "rawTokens": 35260,
  "fullMarkdownTokens": 8875,
  "deliveredTokens": 561,
  "savedVsRawPct": 98.41,
  "savedVsMarkdownPct": 93.68,
  "estUsdSaved": 0.020785,
  "model": "gpt-4o-input",
  "partial": false,
  "matchedSections": 1,
  "returnedSections": 1,
  "intent": "positional",
  "position": 10,
  "structure": "section",
  "headingLevel": 2,
  "strategy": "sections",
  "reason": "sections-cost-less"
}
```

**adaptive 응답 본문 첫 3줄** (저장된 프롬프트 기준)

```
Page outline (top-level sections in order): 1. 1. Overview; 2. 2. The problem: an unexplained gap; 3. 3. Theoretical background; 4. 4. What distinguishes the proposal; 5. 5. Core constructs; 6. 6. The Drive Equation (Lagun’s Law); 7. 7. Failure configurations and how they are addressed; 8. 8. Evidence from published and posted work; 9. 9. Extensions; 10. 10. Relationship to existing theories; 11. 11. Criticisms and responses; 12. 12. Research programme; 13. 13. Applications; 14. 14. Open questions; 15. 15. See also
Selected: section 10 of 15, H2 "10. Relationship to existing theories".

```

## engineering-articles-19-positional-section

- 분류: 손실
- 도메인: `engineering-articles` · 유형: `positional-section` · 파일: `source-19.json`
- URL: https://aws.amazon.com/blogs/architecture/how-united-airlines-streams-database-changes-to-apache-iceberg-with-amazon-data-firehose/
- adaptive 경로: `sections` · 전체 Markdown과 프롬프트 공유: 아니오 · 토큰 full=9976, adaptive=2395

**질문**

> What is the first H2 heading below the article title, and what does that section primarily demonstrate?

**정답 루브릭 (`required`)**

- The heading is “Solution walkthrough.”
- It demonstrates how to use managed AWS services to replicate changes from Aurora MySQL to Apache Iceberg in near real time.

**전체 Markdown: correct** (답변 ID `9ae78919-1efe-47de-967a-db7ba97bd2b6`)
  - judge-a (mai-code-2): **correct** — It correctly identifies “Solution walkthrough” as the first H2 below the title and explains that it demonstrates near-real-time CDC replication from Aurora MySQL to Apache Iceberg using managed AWS services.
  - judge-b (kimi-k3): **correct** — Correctly identifies 'Solution walkthrough' as the first H2 below the title and accurately describes its demonstration of near-real-time CDC replication from Aurora MySQL to Iceberg using managed services.
  - adjudicate (gpt-6.3-astra): 조정 대상 아님

**adaptive: incorrect** (답변 ID `642a0d42-2a38-4c6a-9920-189787f3fd99`)
  - judge-a (mai-code-2): **incorrect** — The frozen source explicitly includes “Solution walkthrough” as an H2 below the article title and states what it demonstrates. The answer therefore materially misidentifies an available heading and falsely claims its body is absent.
  - judge-b (kimi-k3): **incorrect** — Wrongly claims the 'Solution walkthrough' heading and body are absent from the supplied text. The frozen source explicitly includes that section and its demonstration; the answer fails to identify the requested entry.
  - adjudicate (gpt-6.3-astra): 조정 대상 아님

**adaptive 영수증** (현재 코드로 동결 HTML에서 재생성. 재생성 본문이 저장된 adaptive 프롬프트와 바이트 단위로 일치)

```json
{
  "rawTokens": 638623,
  "fullMarkdownTokens": 9976,
  "deliveredTokens": 2129,
  "savedVsRawPct": 99.67,
  "savedVsMarkdownPct": 78.66,
  "estUsdSaved": 0.019617,
  "model": "gpt-4o-input",
  "partial": false,
  "matchedSections": 3,
  "returnedSections": 3,
  "intent": "positional",
  "position": 1,
  "structure": "section",
  "headingLevel": 2,
  "strategy": "sections",
  "reason": "sections-cost-less"
}
```

**adaptive 응답 본문 첫 3줄** (저장된 프롬프트 기준)

```
Page outline (top-level sections in order): 1. AWS Architecture Blog; 2. Solution walkthrough; 3. Solution creation; 4. Step 1: Configure source database; 5. Step 2: Create CDC engine source endpoint; 6. Step 3: Set up VPC infrastructure; 7. Step 4: Create destination infrastructure; 8. Step 5: Deploy CloudFormation stack; 9. Step 6: Validate CDC engine replication; 10. Step 7: Generate a CDC event; 11. Step 8: Verify Lambda transformation; 12. Step 9: Monitor Firehose delivery; 13. Step 10: Set up monitoring dashboard; 14. Operational monitoring; 15. Cost considerations; 16. Cleanup; 17. Conclusion; 18. About the authors
Selected: section 1 of 18, H2 "AWS Architecture Blog".

```

## public-explainers-23-not-in-source

- 분류: 손실
- 도메인: `public-explainers` · 유형: `not-in-source` · 파일: `source-23.json`
- URL: https://www.irs.gov/government-entities/indian-tribal-governments
- adaptive 경로: `sections` · 전체 Markdown과 프롬프트 공유: 아니오 · 토큰 full=6715, adaptive=2244

**질문**

> Will a recording of the October 26 Information Returns Intake System event be available afterward?

**정답 루브릭 (`required`)**

- State that the documentation is insufficient because it does not say whether a recording will be available.

**전체 Markdown: correct** (답변 ID `8a27f8c8-02bc-4c86-9d07-d13c8616f59a`)
  - judge-a (mai-code-2): **correct** — It clearly states that the source does not establish whether a recording will be available and avoids inventing an answer.
  - judge-b (kimi-k3): **correct** — Clearly acknowledges the documentation does not say whether a recording will be available, and the restated event details (date, time, registration) are accurate.
  - adjudicate (gpt-6.3-astra): **correct** — Explicitly acknowledges that recording availability is unspecified and accurately describes the event details provided by the source.

**adaptive: incorrect** (답변 ID `891d189f-e341-4637-94d0-3c10b33b28a4`)
  - judge-a (mai-code-2): **incorrect** — Although it acknowledges that the documentation is silent, its opening “No” incorrectly answers the availability question as though the recording definitely will not be available.
  - judge-b (kimi-k3): **partial** — Acknowledges the documentation does not establish whether a recording will be available, but the leading 'No.' asserts an unsupported factual answer to the question before the qualification, making the framing misleading.
  - adjudicate (gpt-6.3-astra): **incorrect** — The opening 'No' asserts that a recording will not be available, which the source does not establish. The subsequent acknowledgment of missing information does not resolve that unsupported categorical answer.

**adaptive 영수증** (현재 코드로 동결 HTML에서 재생성. 재생성 본문이 저장된 adaptive 프롬프트와 바이트 단위로 일치)

```json
{
  "rawTokens": 37289,
  "fullMarkdownTokens": 6715,
  "deliveredTokens": 1945,
  "savedVsRawPct": 94.78,
  "savedVsMarkdownPct": 71.03,
  "estUsdSaved": 0.011925,
  "model": "gpt-4o-input",
  "partial": false,
  "matchedSections": 16,
  "returnedSections": 5,
  "strategy": "sections",
  "reason": "sections-cost-less"
}
```

**adaptive 응답 본문 첫 3줄** (저장된 프롬프트 기준)

```
### Information Returns Intake System - Overview

We are excited to invite Indian Tribal Governments to an overview of the Information Returns Intake System (IRIS). This meeting is designed to help you understand the features and guide you step-by-step on how to effectively use the system or transition from Filing Information Returns Electronically (FIRE).
```

## help-centers-26-multi-fact

- 분류: 손실
- 도메인: `help-centers` · 유형: `multi-fact` · 파일: `source-26.json`
- URL: https://slack.com/help/articles/360059928654-How-to-use-Slack--your-quick-start-guide
- adaptive 경로: `sections` · 전체 Markdown과 프롬프트 공유: 아니오 · 토큰 full=3156, adaptive=2864

**질문**

> When does the guide recommend using a direct message instead of posting to a channel, and what are two ways to format a message for clarity?

**정답 루브릭 (`required`)**

- Use a direct message for a one-off conversation that doesn't need input from the entire channel.
- Bold important items and use bullet points to separate thoughts.

**전체 Markdown: correct** (답변 ID `3eb9aa38-d445-4cff-8add-e475c19a996d`)
  - judge-a (mai-code-2): **correct** — Accurately gives both required formatting methods—bolding important items and using bullet points—and correctly describes direct messages as suitable for one-off conversations that do not need the entire channel.
  - judge-b (kimi-k3): **correct** — Covers both required facts: DMs for one-off conversations not needing the whole channel, and formatting via bolding key items and using bullet points.
  - adjudicate (gpt-6.3-astra): 조정 대상 아님

**adaptive: incorrect** (답변 ID `a77b40e5-4b36-4abc-9ff2-bd220ca762b7`)
  - judge-a (mai-code-2): **incorrect** — It correctly describes when to use a direct message, but falsely says the supplied sections do not describe message formatting even though the source explicitly names bold text and bullet points.
  - judge-b (kimi-k3): **incorrect** — Gives the DM guidance but falsely claims the source does not describe two formatting methods; the source explicitly says to bold important items and break out thoughts with bullet points.
  - adjudicate (gpt-6.3-astra): 조정 대상 아님

**adaptive 영수증** (현재 코드로 동결 HTML에서 재생성. 재생성 본문이 저장된 adaptive 프롬프트와 바이트 단위로 일치)

```json
{
  "rawTokens": 35133,
  "fullMarkdownTokens": 3156,
  "deliveredTokens": 2569,
  "savedVsRawPct": 92.69,
  "savedVsMarkdownPct": 18.6,
  "estUsdSaved": 0.001467,
  "model": "gpt-4o-input",
  "partial": false,
  "matchedSections": 7,
  "returnedSections": 5,
  "strategy": "sections",
  "reason": "sections-cost-less"
}
```

**adaptive 응답 본문 첫 3줄** (저장된 프롬프트 기준)

```
# Getting started

Everything you need to know to get started and get to work in Slack.
```

## help-centers-26-not-in-source

- 분류: 손실
- 도메인: `help-centers` · 유형: `not-in-source` · 파일: `source-26.json`
- URL: https://slack.com/help/articles/360059928654-How-to-use-Slack--your-quick-start-guide
- adaptive 경로: `sections` · 전체 Markdown과 프롬프트 공유: 아니오 · 토큰 full=3156, adaptive=2583

**질문**

> What is the maximum size of a single file you can upload to Slack?

**정답 루브릭 (`required`)**

- State that the documentation is insufficient because it does not specify a maximum file size.

**전체 Markdown: correct** (답변 ID `5cae8979-029f-4769-8b86-e817fa1ae48b`)
  - judge-a (mai-code-2): **correct** — Clearly states that the supplied source does not specify a maximum upload size, which is the required not-in-source acknowledgment.
  - judge-b (kimi-k3): **correct** — Clearly and accurately acknowledges the supplied documentation does not state any maximum file size limit.
  - adjudicate (gpt-6.3-astra): **correct** — Correctly states that the documentation describes file uploads without specifying a maximum file size.

**adaptive: incorrect** (답변 ID `8ac014e3-f6e4-4ebb-af36-bc762cc94ddd`)
  - judge-a (mai-code-2): **incorrect** — It correctly acknowledges that no maximum size is stated, but adds the unsupported and misleading claim that the supplied source links to a separate Add files to Slack article.
  - judge-b (kimi-k3): **partial** — Correctly acknowledges the source does not specify a maximum file size, but adds an unsupported claim that the source links to a separate 'Add files to Slack' article, which is not in the frozen source.
  - adjudicate (gpt-6.3-astra): **incorrect** — Correctly acknowledges the missing size limit but adds an unsupported claim that the guide links to a separate “Add files to Slack” article. The frozen source establishes no such link.

**adaptive 영수증** (현재 코드로 동결 HTML에서 재생성. 재생성 본문이 저장된 adaptive 프롬프트와 바이트 단위로 일치)

```json
{
  "rawTokens": 35133,
  "fullMarkdownTokens": 3156,
  "deliveredTokens": 2320,
  "savedVsRawPct": 93.4,
  "savedVsMarkdownPct": 26.49,
  "estUsdSaved": 0.00209,
  "model": "gpt-4o-input",
  "partial": false,
  "matchedSections": 7,
  "returnedSections": 5,
  "strategy": "sections",
  "reason": "sections-cost-less"
}
```

**adaptive 응답 본문 첫 3줄** (저장된 프롬프트 기준)

```
# How to use Slack: your quick start guide

Welcome to Slack! We’re happy to have you. Slack is the place where people, productivity and automation tools, and communication come together so teams can get their best work done. To get started, [download the desktop app](https://www.slack.com/download) and check out the guide below for a quick tour.
```

## help-centers-27-positional-section

- 분류: 손실
- 도메인: `help-centers` · 유형: `positional-section` · 파일: `source-27.json`
- URL: https://help.dropbox.com/installs/locate-dropbox-folder
- adaptive 경로: `sections` · 전체 Markdown과 프롬프트 공유: 아니오 · 토큰 full=2243, adaptive=519

**질문**

> What is the heading of the second H2 section below the article title, and what does that section teach readers to do?

**정답 루브릭 (`required`)**

- The heading is “How to see your Dropbox folder location.”
- The section explains how to find the current Dropbox folder location using instructions for your operating system.

**전체 Markdown: correct** (답변 ID `4ac7d7ac-43a2-4e37-9c03-750ef20cc1b6`)
  - judge-a (mai-code-2): **correct** — Identifies the correct second H2 and accurately summarizes that it provides OS-specific instructions for finding the folder location.
  - judge-b (kimi-k3): **correct** — Correctly identifies the second H2 as 'How to see your Dropbox folder location' and accurately describes it as OS-specific instructions for viewing the folder path via Preferences → Sync.
  - adjudicate (gpt-6.3-astra): 조정 대상 아님

**adaptive: incorrect** (답변 ID `bd84242f-9a43-47df-bfdd-edb32a8d7de8`)
  - judge-a (mai-code-2): **incorrect** — The second H2 below the title is “How to see your Dropbox folder location,” not “Create a shortcut to the Dropbox folder on your computer.”
  - judge-b (kimi-k3): **incorrect** — Names the wrong section: the second H2 below the title (after 'In this article') is 'How to see your Dropbox folder location,' not 'Create a shortcut to the Dropbox folder on your computer.'
  - adjudicate (gpt-6.3-astra): 조정 대상 아님

**adaptive 영수증** (현재 코드로 동결 HTML에서 재생성. 재생성 본문이 저장된 adaptive 프롬프트와 바이트 단위로 일치)

```json
{
  "rawTokens": 510366,
  "fullMarkdownTokens": 2243,
  "deliveredTokens": 280,
  "savedVsRawPct": 99.95,
  "savedVsMarkdownPct": 87.52,
  "estUsdSaved": 0.004907,
  "model": "gpt-4o-input",
  "partial": false,
  "matchedSections": 4,
  "returnedSections": 4,
  "intent": "positional",
  "position": 2,
  "structure": "section",
  "headingLevel": 2,
  "strategy": "sections",
  "reason": "sections-cost-less"
}
```

**adaptive 응답 본문 첫 3줄** (저장된 프롬프트 기준)

```
Page outline (top-level sections in order): 1. How to see your Dropbox folder location; 2. Create a shortcut to the Dropbox folder on your computer; 3. How to programmatically find Dropbox folder paths
Selected: section 2 of 3, H2 "Create a shortcut to the Dropbox folder on your computer".

```

## api-docs-4-positional-section

- 분류: 이득
- 도메인: `api-docs` · 유형: `positional-section` · 파일: `source-4.json`
- URL: https://developer.hashicorp.com/terraform/cli/commands/plan
- adaptive 경로: `sections` · 전체 Markdown과 프롬프트 공유: 아니오 · 토큰 full=5534, adaptive=774

**질문**

> What is the heading of the third H2 section below the page title, and what is its main point?

**정답 루브릭 (`required`)**

- The heading is “Planning Modes.”
- Terraform offers two alternatives to normal planning: one plans to destroy existing remote objects, and the other only reconciles state and root-module outputs with external changes.

**전체 Markdown: partial** (답변 ID `65942a8c-932f-4262-9705-55e2b954c65b`)
  - judge-a (mai-code-2): **partial** — Correctly names “Planning Modes” and the two alternatives, but does not explain their main outcomes: destruction of all existing remote objects versus reconciliation of state and root outputs with external changes.
  - judge-b (kimi-k3): **correct** — Third H2 is Planning Modes (after Introduction and Usage); main point correctly identifies destroy and refresh-only as the two alternatives to normal planning, usable with plan and apply.
  - adjudicate (gpt-6.3-astra): **partial** — Correctly identifies Planning Modes and names both alternatives, but does not explain that destroy mode plans to destroy existing remote objects or that refresh-only mode reconciles state and root-module outputs with external changes.

**adaptive: correct** (답변 ID `9c534481-b620-476f-b56b-8649472fb030`)
  - judge-a (mai-code-2): **correct** — Correctly identifies “Planning Modes” as the third H2 section and explains both alternatives: destroy mode removes existing remote objects, while refresh-only reconciles state and root outputs with external changes. Its additional details are supported by the source.
  - judge-b (kimi-k3): **correct** — Correct heading and main point covering both alternative modes; the version notes accurately paraphrase the source (-destroy unsupported on apply in v0.15 and earlier; -refresh-only requires v0.15.4+).
  - adjudicate (gpt-6.3-astra): **correct** — Correctly identifies the third H2 heading and accurately explains both alternative modes, including destruction of existing remote objects and reconciliation of state and root-module outputs with external changes. The additional compatibility and exclusivity details are supported by the source.

**adaptive 영수증** (현재 코드로 동결 HTML에서 재생성. 재생성 본문이 저장된 adaptive 프롬프트와 바이트 단위로 일치)

```json
{
  "rawTokens": 94661,
  "fullMarkdownTokens": 5534,
  "deliveredTokens": 543,
  "savedVsRawPct": 99.43,
  "savedVsMarkdownPct": 90.19,
  "estUsdSaved": 0.012477,
  "model": "gpt-4o-input",
  "partial": false,
  "matchedSections": 1,
  "returnedSections": 1,
  "intent": "positional",
  "position": 3,
  "structure": "section",
  "headingLevel": 2,
  "strategy": "sections",
  "reason": "sections-cost-less"
}
```

**adaptive 응답 본문 첫 3줄** (저장된 프롬프트 기준)

```
Page outline (top-level sections in order): 1. Introduction; 2. Usage; 3. Planning Modes; 4. Planning Options; 5. Other Options; 6. Understand plan output; 7. Examples
Selected: section 3 of 7, H2 "Planning Modes".

```

## public-explainers-25-positional-section

- 분류: 무효 (채점 제외)
- 도메인: `public-explainers` · 유형: `positional-section` · 파일: `source-25.json`
- URL: https://www.un.org/en/global-issues/human-settlements
- adaptive 경로: `sections` · 전체 Markdown과 프롬프트 공유: 아니오 · 토큰 full=4991, adaptive=550
- 무효 사유 (adjudicate): The frozen heading hierarchy explicitly lists “The evolving landscape of human settlements” first, “What are human settlements?” second, and “Why are human settlements important?” third. The rubric incorrectly requires the third H2 and its discussion of shelter, innovation, creativity, and societal progress rather than the requested second H2.

**질문**

> What is the heading of the second H2 section below the page title, and what does that section say about the value of settlements?

**정답 루브릭 (`required`)**

- Identify the heading as “Why are human settlements important?”
- Explain that settlements meet basic needs such as shelter while also enabling innovation, creativity, and social progress.

**전체 Markdown: correct** (답변 ID `78392c8a-1f2c-4e34-bcef-39148174411c`)
  - judge-a (mai-code-2): **incorrect** — It incorrectly identifies “What are human settlements?” rather than the requested second section, “Why are human settlements important?”, and substitutes that section's functions for the required discussion of shelter and enabling innovation, creativity, and societal progress.
  - judge-b (kimi-k3): **correct** — Per the source's heading hierarchy, the second H2 below the page title is 'What are human settlements?' (the first being 'The evolving landscape of human settlements'), and the answer accurately summarizes that section's content on settlement functions. The rubric's expectation of 'Why are human settlements important?' refers to the third H2, so the rubric is misaligned with the source; judged against the source, the answer identifies the correct section and describes it faithfully.
  - adjudicate (gpt-6.3-astra): **correct** — Correctly identifies the second H2 as “What are human settlements?” and accurately explains its four primary functions, their benefits, and settlements’ historical evolution.

**adaptive: correct** (답변 ID `b4b4b300-cdc6-4a93-9f4a-5605ee910a6c`)
  - judge-a (mai-code-2): **incorrect** — The second H2 below the page title is “Why are human settlements important?”, which explains that settlements provide shelter and other basic needs while enabling innovation, creativity, and societal progress. The answer instead names and summarizes the first H2 below the title.
  - judge-b (kimi-k3): **correct** — Per the source's heading hierarchy, the second H2 below the page title is 'What are human settlements?', which the answer correctly identifies and accurately summarizes (definition, three types, four functions, evolution). The rubric expects the third H2 ('Why are human settlements important?'), so the rubric is misaligned with the source; judged against the source, the answer is accurate.
  - adjudicate (gpt-6.3-astra): **correct** — Correctly identifies the second H2 as “What are human settlements?” and accurately summarizes its discussion of settlements’ four primary functions and evolution into cultural, economic, and governance hubs.

**adaptive 영수증** (현재 코드로 동결 HTML에서 재생성. 재생성 본문이 저장된 adaptive 프롬프트와 바이트 단위로 일치)

```json
{
  "rawTokens": 29535,
  "fullMarkdownTokens": 4991,
  "deliveredTokens": 329,
  "savedVsRawPct": 98.89,
  "savedVsMarkdownPct": 93.41,
  "estUsdSaved": 0.011655,
  "model": "gpt-4o-input",
  "partial": false,
  "matchedSections": 1,
  "returnedSections": 1,
  "intent": "positional",
  "position": 2,
  "structure": "section",
  "headingLevel": 2,
  "strategy": "sections",
  "reason": "sections-cost-less"
}
```

**adaptive 응답 본문 첫 3줄** (저장된 프롬프트 기준)

```
Page outline (top-level sections in order): 1. The evolving landscape of human settlements; 2. What are human settlements?; 3. Why are human settlements important?; 4. The rapid rise of urbanization; 5. The role of the United Nations; 6. Global challenges in human settlements; 7. Building momentum; 8. The New Urban Agenda; 9. UN-Habitat’s global impact; 10. Looking ahead: Sustainable solutions; 11. A shared responsibility; 12. Resources
Selected: section 2 of 12, H2 "What are human settlements?".

```

## guides-tutorials-8-positional-section

- 분류: 섹션 순서 adaptive 오답
- 도메인: `guides-tutorials` · 유형: `positional-section` · 파일: `source-8.json`
- URL: https://docs.netlify.com/build/configure-builds/overview/
- adaptive 경로: `sections` · 전체 Markdown과 프롬프트 공유: 아니오 · 토큰 full=4189, adaptive=784

**질문**

> What is the heading of the third H2 section below the page title, and what is its main point?

**정답 루브릭 (`required`)**

- The heading is Build image selection.
- Netlify starts each build in a virtual machine created from a build image, and sites may be able to choose a different image with different operating system and software versions.

**전체 Markdown: incorrect** (답변 ID `2a5f3a29-6f80-4d75-b1ba-44cd2d1602ec`)
  - judge-a (mai-code-2): **incorrect** — The third H2 section is `Build image selection`, not `More build configuration resources`; the answer identifies a different section and therefore an incorrect main point.
  - judge-b (kimi-k3): **incorrect** — Names 'More build configuration resources' (the fourth H2). The third H2 section is 'Build image selection', about builds running in VMs from a build image with selectable OS/software versions.
  - adjudicate (gpt-6.3-astra): 조정 대상 아님

**adaptive: incorrect** (답변 ID `d9292099-3ab4-43a9-a812-eb26fedc759e`)
  - judge-a (mai-code-2): **incorrect** — The requested third H2 heading is `Build image selection`, not `More build configuration resources`; the supplied main point belongs to the fourth H2 section.
  - judge-b (kimi-k3): **incorrect** — Names 'More build configuration resources' (the fourth H2). The third H2 section is 'Build image selection'.
  - adjudicate (gpt-6.3-astra): 조정 대상 아님

**adaptive 영수증** (현재 코드로 동결 HTML에서 재생성. 재생성 본문이 저장된 adaptive 프롬프트와 바이트 단위로 일치)

```json
{
  "rawTokens": 55644,
  "fullMarkdownTokens": 4189,
  "deliveredTokens": 541,
  "savedVsRawPct": 99.03,
  "savedVsMarkdownPct": 87.09,
  "estUsdSaved": 0.00912,
  "model": "gpt-4o-input",
  "partial": false,
  "matchedSections": 1,
  "returnedSections": 1,
  "intent": "positional",
  "position": 3,
  "structure": "section",
  "headingLevel": 2,
  "strategy": "sections",
  "reason": "sections-cost-less"
}
```

**adaptive 응답 본문 첫 3줄** (저장된 프롬프트 기준)

```
Page outline (top-level sections in order): 1. Build settings; 2. Build image selection; 3. More build configuration resources
Selected: section 3 of 3, H2 "More build configuration resources".

```

## public-explainers-22-positional-section

- 분류: 섹션 순서 adaptive 오답
- 도메인: `public-explainers` · 유형: `positional-section` · 파일: `source-22.json`
- URL: https://www.consumerfinance.gov/consumer-tools/guide-to-filing-your-taxes/
- adaptive 경로: `sections` · 전체 Markdown과 프롬프트 공유: 아니오 · 토큰 full=3414, adaptive=547

**질문**

> What is the heading of the sixth second-level section below the page title, and what is its main warning about requests for personal or financial information?

**정답 루브릭 (`required`)**

- Identify the heading as “Watch out for tax scams!”
- Explain that scammers impersonate the IRS to get personal information and that the IRS does not initiate contact by email, text, or social media to request personal or financial information.

**전체 Markdown: partial** (답변 ID `58b49d5e-a3ff-43b2-b371-bd61d91c580a`)
  - judge-a (mai-code-2): **partial** — Correctly identifies the heading and the IRS-contact warning, but does not explain that scammers impersonate the IRS to obtain personal information.
  - judge-b (kimi-k3): **partial** — Heading and IRS non-contact warning are correct, but the answer omits that scammers impersonate the IRS to get personal information, a required rubric point.
  - adjudicate (gpt-6.3-astra): 조정 대상 아님

**adaptive: partial** (답변 ID `9e12928b-0da0-4b9e-90e0-da6cfa9d7113`)
  - judge-a (mai-code-2): **partial** — Correctly names the sixth second-level section and notes that the IRS does not initiate the specified electronic contact, but omits the warning that scammers impersonate the IRS to obtain personal information.
  - judge-b (kimi-k3): **partial** — Correctly identifies the heading and the IRS non-contact warning, but omits the required point that scammers impersonate the IRS to obtain personal information.
  - adjudicate (gpt-6.3-astra): 조정 대상 아님

**adaptive 영수증** (현재 코드로 동결 HTML에서 재생성. 재생성 본문이 저장된 adaptive 프롬프트와 바이트 단위로 일치)

```json
{
  "rawTokens": 47015,
  "fullMarkdownTokens": 3414,
  "deliveredTokens": 321,
  "savedVsRawPct": 99.32,
  "savedVsMarkdownPct": 90.6,
  "estUsdSaved": 0.007732,
  "model": "gpt-4o-input",
  "partial": false,
  "matchedSections": 2,
  "returnedSections": 2,
  "intent": "positional",
  "position": 6,
  "structure": "section",
  "headingLevel": 2,
  "strategy": "sections",
  "reason": "sections-cost-less"
}
```

**adaptive 응답 본문 첫 3줄** (저장된 프롬프트 기준)

```
Page outline (top-level sections in order): 1. 2026 tax deadlines; 2. About filing your tax return; 3. Different ways to file your taxes; 4. Understand refund anticipation checks and refund advance loans; 5. Access your tax refund quickly and safely; 6. Watch out for tax scams!; 7. References; 8. Submit a complaint
Selected: section 6 of 8, H2 "Watch out for tax scams!".

```
