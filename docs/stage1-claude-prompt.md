# Stage 1 — Claude Code 작업 프롬프트

맥북에서 이 저장소를 클론한 뒤, 아래 프롬프트를 **그대로 복사해** Claude Code에 붙여넣으면 1주차 산출물
(`src/core/analyzer.ts`, `src/mcp/server.ts`, `scripts/benchmark.ts`)을 만들 수 있습니다.

## 준비

```bash
git clone https://github.com/won-topiaa/token-xray-mcp.git
cd token-xray-mcp
claude            # Claude Code 실행
```

- Node.js 20 이상 (`node -v`)
- 2주차 Amplify 작업을 위해 **AWS Agent Toolkit의 `amplify` 스킬**을 미리 설치해 두면 그 세션 로그가 그대로 제출 증빙이 됩니다.
- 이 저장소에는 현재 문서만 있습니다. 코드는 이 프롬프트로 새로 만듭니다.

## 붙여넣을 프롬프트

````text
새 TypeScript 프로젝트로 `token-xray-mcp`를 만들어 줘. 목적은 AI 에이전트가 웹페이지를 읽을 때 어디서 토큰이 낭비되는지 해부하고, 기존 Markdown 변환기(Readability/Jina)보다도 토큰을 더 줄이는 2단계 섹션 핀셋 MCP를 구현하는 거야.

1. **코어 파서 & X-Ray 분해 엔진 (`src/core/analyzer.ts`)**
   - 입력: URL 또는 Raw HTML 문자열
   - `js-tiktoken`(`o200k_base`)으로 토큰을 정확히 계산하고, 전체 토큰을 아래 4개 버킷으로 분해해 비율(%)과 토큰 수를 반환해:
     1) `scripts_styles` (`<script>`, `<style>`, SVG, JSON-LD 등 비가시 데이터)
     2) `chrome_nav` (`<nav>`, `<header>`, `<footer>`, `<aside>`, 쿠키 배너, 링크 밀도 높은 메뉴)
     3) `ads_recommendations` (광고/추천/관련글 패턴 블록)
     4) `main_content` (실제 본문: Defuddle 또는 `@mozilla/readability` + Turndown Markdown)
   - 이어서 `main_content`를 H1~H3 제목 및 표(`<table>`) 기준으로 섹션 배열(`id`, `heading`, `token_count`, `preview`)로 쪼개서 반환해.

2. **2단계 MCP 서버 (`src/mcp/server.ts`, `@modelcontextprotocol/sdk`)**
   - `inspect_outline(url)`: 본문 전체를 덤프하지 않고 페이지 제목, 총 Raw/Markdown 토큰 수, 섹션 목록(`id`, `heading`, `token_count`)만 ~150토큰 이내로 가볍게 반환.
   - `read_sections(url, section_ids, mode)`: 지정한 `section_ids`만 깔끔한 Markdown 또는 압축 JSON으로 반환하고, 매 호출마다 `receipt` (`rawTokens`, `fullMarkdownTokens`, `deliveredTokens`, `savedVsRawPct`, `savedVsMarkdownPct`, `estUsdSaved`)를 함께 출력.

3. **50개 실전 URL 벤치마크 스크립트 (`scripts/benchmark.ts`)**
   - 기술 문서(MDN, AWS Docs, React Docs), 뉴스(Reuters, BBC), 상품/리뷰 페이지(이커머스 스냅샷 포함), 금융/공시 페이지 등 30~50개 샘플 URL 목록을 순회하면서 `Raw HTML 토큰` vs `Readability 전체 Markdown 토큰` vs `2단계 핀셋 추출(상위 1~2개 관련 섹션 기준) 토큰`과 본문 보존율을 측정해 `benchmark-results.json`과 요약 표를 출력해.

먼저 패키지 설치하고 1·2·3번 구현한 뒤, 테스트와 벤치마크 실행 결과까지 보여 줘.
````

## 이 프롬프트에 덧붙이면 좋은 지시 (선택)

프롬프트를 붙인 직후, 한두 줄로 아래를 더하면 1주차 완료 기준에 더 빨리 닿습니다.

- `docs/architecture.md`의 4-버킷 규칙과 `receipt` 필드 정의를 그대로 따라 달라 (버킷 합계 = rawTokens 보장, 컨테이너 단위 분류).
- 단위 테스트는 **저장된 HTML 픽스처**로만 돌려라(CI에서 네트워크 호출 금지).
- 벤치마크 결과에는 `bodyRetention`(참조 본문 보존율)을 반드시 포함하고, 절감률보다 보존율을 먼저 보고하라.
- `.env`, API 키, 계정 ID를 만들지 말고, 커밋 전에 시크릿 스캔을 한 번 돌려라.

## 완료 기준 (1주차)

1. `npm test` 통과 (픽스처 기반)
2. Claude Code에 stdio MCP로 붙여 `inspect_outline` → `read_sections` 호출이 되고 `receipt`가 출력됨
3. `benchmark-results.json` 생성 + 요약 표 확보 → `README.md` §6의 인용 수치를 실측치로 교체
4. 두 단계 경로가 답 섹션을 잃은 URL이 하나도 없음(보존율 ≥ 0.99)
