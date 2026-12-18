// English and Korean text for the site. English is also written in the HTML, so the page reads without scripts.
// Values with markup are our own strings (never page data), applied through data-i18n-html.
const text = {
  en: {
    "home.title": "Token X-Ray — what a docs page costs your AI agent",
    "home.h1": "Your agent reads the whole page. It needs one section.",
    "home.lede": "Paste a documentation URL and a question. Token X-Ray shows where the page's tokens go, then reads it the way the MCP server does: an outline first, then only the sections that answer.",
    "home.dashLink": "Live usage: tokens agents saved through this server →",
    "home.samples": "Samples <span class=\"muted\">(measured ahead of time, no server call)</span>",
    "home.url": "Page URL",
    "home.question": "Question <span class=\"muted\">(optional)</span>",
    "home.go": "X-Ray it",
    "home.readCosts": "What one read costs",
    "home.whereRaw": "Where the raw HTML goes",
    "home.outlineFirst": "Outline the agent sees first",
    "home.received": "What the agent received",
    "home.connectTitle": "Use it from your agent",
    "home.connectBody": "This site is also a remote MCP server. Point Claude Code, Cursor or any MCP client at it; no install, no account.",
    "home.otherClients": "Cursor, Claude Desktop and other clients (<code>mcpServers</code> JSON)",
    "home.tools": "Tools: <code>inspect_outline</code>, <code>read_sections</code>, <code>read_relevant</code>, <code>read_adaptive</code>, <code>rank_pages</code>. The hosted server reads public pages only.",
    "home.evidenceTitle": "Does reading less lose answers?",
    "home.evidence": "On 96 developer documentation pages the system had never seen (holdouts v26–v28), an answering model given the MCP's read got <strong>473 of 480</strong> fact questions right; given the full page, <strong>475 of 480</strong>. The last holdout (v28, 32 new pages) had <strong>no question the full page got right and the MCP read got wrong</strong>, at 51.9% fewer tokens. Questions were written and judged blind by separate models.",
    "home.foot": "Token counts use the <code>o200k_base</code> tokenizer; dollar figures use the input price in <code>config/pricing.json</code>. Pages are fetched as static HTML: no JavaScript rendering on this site.",
    "copy": "Copy", "copied": "Copied", "copyManual": "Select and copy",
    "bucket.scripts_styles": "Scripts & styles", "bucket.chrome_nav": "Navigation & page chrome",
    "bucket.ads_recommendations": "Ads & recommendations", "bucket.main_content": "Main content",
    "partial.truncated": "Page was larger than 5 MB and was cut off",
    "partial.login_wall": "Looks like a login wall",
    "partial.blocked": "The site may have blocked the request",
    "partial.js_required": "Page needs JavaScript; this site reads static HTML only",
    "partial.thin_content": "Very little readable content",
    "family.api-docs": "API reference", "family.guide": "Guide / tutorial",
    "family.engineering": "Engineering article", "family.help-center": "Help center",
    "fullPage": "Full page",
    "fewerThanMarkdown": "fewer tokens than the full Markdown",
    "outlineOnlyNote": "Outline only. Add a question to see what the MCP would send for it.",
    "vsRaw": "{pct}% fewer than the raw HTML an agent's fetch tool would pass along.",
    "shortPage": "This page is short enough that sending it whole is the cheaper, safer read. The MCP decides that per question.",
    "row.raw": "Raw HTML", "row.markdown": "Full Markdown",
    "row.ours": "Token X-Ray (read_adaptive)", "row.outline": "Outline (inspect_outline)",
    "tokens": "{n} tokens", "tokensParen": "({n} tokens)",
    "perThousand": "{usd} per 1,000 reads",
    "priceNote": "Priced at ${price} per million input tokens ({model}). Tokenizer {tokenizer}.",
    "firstSections": "First {shown} of {total} sections.",
    "readReason": "Question: “{question}” · {how}",
    "sentFull": "sent the full page", "sentSections": "sent the matching sections",
    "excerptCut": "[first 4,000 characters shown]",
    "noQuestion": "No question given.",
    "license": "Sample content © its authors, {link}. Measured {date}.",
    "loadingSample": "Loading sample…",
    "fetching": "Fetching and measuring the page… (up to 15 s)",
    "requestFailed": "Request failed ({status})",
    "dash.title": "Token X-Ray — live usage",
    "dash.h1": "Live usage",
    "dash.lede": "Every read an agent makes through this site's MCP endpoint, counted. Only numbers are stored: no URLs, page content, questions or addresses.",
    "dash.loading": "Loading…",
    "dash.saved": "Tokens saved", "dash.reads": "Agent reads",
    "dash.delivered": "Delivered vs full pages", "dash.usd": "Input cost avoided",
    "dash.savedPct": "{pct}% less than full pages", "dash.noReads": "no reads yet",
    "dash.calls": "{n} tool calls in all", "dash.ofFull": "of {n} tokens in full",
    "dash.price": "at ${price} per million input tokens",
    "dash.byDay": "By day",
    "dash.byDayNote": "Per day (UTC): full Markdown of the pages agents read, against what the MCP actually sent, outline calls included.",
    "dash.full": "Full pages", "dash.sent": "Sent by the MCP",
    "dash.dayReads": "{n} reads",
    "dash.dayTitle": "{day}: {reads} reads, {sent} of {full} tokens",
    "dash.howTitle": "How it is counted",
    "dash.how1": "<strong>Reads</strong> (<code>read_sections</code>, <code>read_relevant</code>, <code>read_adaptive</code>) are compared with the full Markdown of the page they read.",
    "dash.how2": "<strong>Outline and ranking calls</strong> (<code>inspect_outline</code>, <code>rank_pages</code>) are counted as pure cost: their tokens are added to what was sent and they bring no page of their own, so a two-step read is not counted twice.",
    "dash.how3": "The baseline is the page's full Markdown, not its raw HTML; against raw HTML the saving is larger (<span id=\"raw-note\"></span>).",
    "dash.how4": "Demo runs on the home page are counted apart (<span id=\"web-count\">0</span> so far) and are not in the totals above.",
    "dash.how5": "Token counts use the <code>o200k_base</code> tokenizer; dollars use the input price in <code>config/pricing.json</code>.",
    "dash.rawNote": "{pct}% less than the {n} tokens of raw HTML",
    "dash.back": "← Try it on a page",
    "dash.loadFailed": "Could not load usage ({status})",
  },
  ko: {
    "home.title": "Token X-Ray — 문서 한 페이지가 AI 에이전트에게 드는 비용",
    "home.h1": "에이전트는 페이지 전체를 읽습니다. 필요한 건 한 섹션입니다.",
    "home.lede": "문서 주소와 질문을 넣어 보세요. Token X-Ray가 페이지의 토큰이 어디에 쓰이는지 보여 주고, MCP 서버와 똑같이 읽습니다. 목차를 먼저 보고, 답이 있는 섹션만 가져옵니다.",
    "home.dashLink": "실시간 사용량: 이 서버로 에이전트가 아낀 토큰 →",
    "home.samples": "예시 <span class=\"muted\">(미리 측정한 결과라 서버를 부르지 않습니다)</span>",
    "home.url": "페이지 주소",
    "home.question": "질문 <span class=\"muted\">(선택)</span>",
    "home.go": "분석하기",
    "home.readCosts": "한 번 읽는 데 드는 비용",
    "home.whereRaw": "원본 HTML의 토큰은 어디에 쓰이나",
    "home.outlineFirst": "에이전트가 먼저 보는 목차",
    "home.received": "에이전트가 실제로 받은 내용",
    "home.connectTitle": "내 에이전트에 연결하기",
    "home.connectBody": "이 사이트는 원격 MCP 서버이기도 합니다. Claude Code, Cursor 등 MCP를 지원하는 도구에 주소만 넣으면 됩니다. 설치도, 가입도 필요 없습니다.",
    "home.otherClients": "Cursor, Claude Desktop 등 다른 도구 (<code>mcpServers</code> JSON)",
    "home.tools": "도구: <code>inspect_outline</code>, <code>read_sections</code>, <code>read_relevant</code>, <code>read_adaptive</code>, <code>rank_pages</code>. 이 서버는 공개된 페이지만 읽습니다.",
    "home.evidenceTitle": "덜 읽으면 답을 놓치지 않나요?",
    "home.evidence": "처음 보는 개발자 문서 96개(점검 v26–v28)에서, MCP가 보낸 내용만 받은 답변 모델은 사실 질문 480개 중 <strong>473개</strong>를 맞혔고, 페이지 전체를 받은 경우는 <strong>475개</strong>를 맞혔습니다. 마지막 점검(v28, 새 페이지 32개)에서는 <strong>전체 페이지로는 맞히고 MCP로는 틀린 질문이 하나도 없었고</strong>, 토큰은 51.9% 적게 썼습니다. 질문 작성과 채점은 서로 다른 모델이 정답을 모르는 상태로 했습니다.",
    "home.foot": "토큰 수는 <code>o200k_base</code> 토크나이저로 셉니다. 금액은 <code>config/pricing.json</code>의 입력 단가로 계산합니다. 페이지는 정적 HTML로만 가져오며, 이 사이트에서는 JavaScript를 실행하지 않습니다.",
    "copy": "복사", "copied": "복사됨", "copyManual": "직접 선택해 복사하세요",
    "bucket.scripts_styles": "스크립트·스타일", "bucket.chrome_nav": "메뉴·페이지 틀",
    "bucket.ads_recommendations": "광고·추천", "bucket.main_content": "본문",
    "partial.truncated": "페이지가 5 MB를 넘어 일부만 읽었습니다",
    "partial.login_wall": "로그인이 필요한 페이지로 보입니다",
    "partial.blocked": "사이트가 요청을 막았을 수 있습니다",
    "partial.js_required": "JavaScript가 필요한 페이지입니다. 이 사이트는 정적 HTML만 읽습니다",
    "partial.thin_content": "읽을 수 있는 내용이 거의 없습니다",
    "family.api-docs": "API 문서", "family.guide": "가이드·튜토리얼",
    "family.engineering": "개발 블로그 글", "family.help-center": "도움말 센터",
    "fullPage": "페이지 전체",
    "fewerThanMarkdown": "전체 Markdown보다 적은 토큰",
    "outlineOnlyNote": "목차만 본 결과입니다. 질문을 넣으면 MCP가 실제로 보낼 내용을 볼 수 있습니다.",
    "vsRaw": "에이전트의 일반 웹 읽기 도구가 넘기는 원본 HTML보다 {pct}% 적습니다.",
    "shortPage": "이 페이지는 짧아서 통째로 보내는 편이 더 싸고 안전합니다. MCP가 질문마다 판단합니다.",
    "row.raw": "원본 HTML", "row.markdown": "전체 Markdown",
    "row.ours": "Token X-Ray (read_adaptive)", "row.outline": "목차 (inspect_outline)",
    "tokens": "{n} 토큰", "tokensParen": "({n} 토큰)",
    "perThousand": "1,000번 읽으면 {usd}",
    "priceNote": "입력 토큰 100만 개당 ${price} ({model}) 기준. 토크나이저 {tokenizer}.",
    "firstSections": "전체 {total}개 섹션 중 앞의 {shown}개.",
    "readReason": "질문: “{question}” · {how}",
    "sentFull": "페이지 전체를 보냄", "sentSections": "관련 섹션만 보냄",
    "excerptCut": "[앞부분 4,000자만 표시]",
    "noQuestion": "질문을 넣지 않았습니다.",
    "license": "예시 내용의 저작권은 원저자에게 있습니다. {link}. {date} 측정.",
    "loadingSample": "예시를 불러오는 중…",
    "fetching": "페이지를 가져와 측정하는 중… (최대 15초)",
    "requestFailed": "요청에 실패했습니다 ({status})",
    "dash.title": "Token X-Ray — 실시간 사용량",
    "dash.h1": "실시간 사용량",
    "dash.lede": "에이전트가 이 사이트의 MCP 주소로 페이지를 읽을 때마다 집계합니다. 숫자만 저장하며, 주소·페이지 내용·질문·IP는 저장하지 않습니다.",
    "dash.loading": "불러오는 중…",
    "dash.saved": "아낀 토큰", "dash.reads": "에이전트 읽기 횟수",
    "dash.delivered": "보낸 양 / 전체 페이지", "dash.usd": "아낀 입력 비용",
    "dash.savedPct": "전체 페이지보다 {pct}% 적음", "dash.noReads": "아직 읽은 기록이 없습니다",
    "dash.calls": "도구 호출 총 {n}회", "dash.ofFull": "전체 {n} 토큰 중",
    "dash.price": "입력 토큰 100만 개당 ${price} 기준",
    "dash.byDay": "날짜별",
    "dash.byDayNote": "날짜별(UTC) 에이전트가 읽은 페이지의 전체 Markdown과 MCP가 실제로 보낸 양(목차 호출 포함)을 비교합니다.",
    "dash.full": "전체 페이지", "dash.sent": "MCP가 보낸 양",
    "dash.dayReads": "{n}회",
    "dash.dayTitle": "{day}: 읽기 {reads}회, 전체 {full} 토큰 중 {sent} 토큰",
    "dash.howTitle": "어떻게 세나요",
    "dash.how1": "<strong>읽기 도구</strong>(<code>read_sections</code>, <code>read_relevant</code>, <code>read_adaptive</code>)는 읽은 페이지의 전체 Markdown과 비교합니다.",
    "dash.how2": "<strong>목차·순위 도구</strong>(<code>inspect_outline</code>, <code>rank_pages</code>)는 절감으로 치지 않고 비용으로만 셉니다. 보낸 토큰을 더하기만 하므로 목차를 본 뒤 본문을 읽어도 절감이 두 번 잡히지 않습니다.",
    "dash.how3": "비교 기준은 원본 HTML이 아니라 전체 Markdown입니다. 원본 HTML과 비교하면 절감 폭이 더 큽니다(<span id=\"raw-note\"></span>).",
    "dash.how4": "홈 화면의 데모 실행은 따로 세며(지금까지 <span id=\"web-count\">0</span>회), 위 합계에는 넣지 않습니다.",
    "dash.how5": "토큰 수는 <code>o200k_base</code> 토크나이저로, 금액은 <code>config/pricing.json</code>의 입력 단가로 계산합니다.",
    "dash.rawNote": "원본 HTML {n} 토큰보다 {pct}% 적음",
    "dash.back": "← 페이지로 직접 해 보기",
    "dash.loadFailed": "사용량을 불러오지 못했습니다 ({status})",
  },
};

// Server error messages, shown in Korean when the page is in Korean.
const serverErrors = [
  [/^Send an absolute http\(s\) URL/, "http(s)로 시작하는 전체 주소를 넣어 주세요"],
  [/^Too many requests/, "요청이 너무 많습니다. 1분 뒤에 다시 해 주세요"],
  [/^Private or reserved addresses/, "내부망이나 예약된 주소는 읽을 수 없습니다"],
  [/^Private hosts/, "내부망 주소는 읽을 수 없습니다"],
  [/^Only ports 80 and 443/, "80, 443 포트만 읽을 수 있습니다"],
  [/^Fetch failed: HTTP (\d+)/, "페이지를 가져오지 못했습니다 (HTTP $1)"],
  [/^Fetch failed/, "페이지를 가져오지 못했습니다"],
  [/aborted|timed? ?out/i, "페이지 응답이 너무 늦어 중단했습니다"],
];

const saved = (() => { try { return localStorage.getItem("lang"); } catch { return null; } })();
const fromUrl = new URLSearchParams(location.search).get("lang");
export let lang = ["en", "ko"].includes(fromUrl) ? fromUrl
  : ["en", "ko"].includes(saved) ? saved
  : /^ko\b/i.test(navigator.language ?? "") ? "ko" : "en";

export function t(key, vars = {}) {
  const template = text[lang][key] ?? text.en[key] ?? key;
  return template.replace(/\{(\w+)\}/g, (_, name) => String(vars[name] ?? ""));
}

export function serverError(message) {
  if (lang !== "ko") return message;
  for (const [pattern, korean] of serverErrors) {
    const match = message.match(pattern);
    if (match) return korean.replace("$1", match[1] ?? "");
  }
  return message;
}

export const fmt = n => n.toLocaleString(lang === "ko" ? "ko-KR" : "en-US");

/** Fills every [data-i18n] / [data-i18n-html] element, the title and the switch, then tells the page. */
export function apply(titleKey) {
  document.documentElement.lang = lang;
  if (titleKey) document.title = t(titleKey);
  document.querySelectorAll("[data-i18n]").forEach(node => { node.textContent = t(node.dataset.i18n); });
  document.querySelectorAll("[data-i18n-html]").forEach(node => { node.innerHTML = t(node.dataset.i18nHtml); });
  document.querySelectorAll("[data-lang]").forEach(button => button.setAttribute("aria-pressed", String(button.dataset.lang === lang)));
}

export function setupSwitch(titleKey, onChange) {
  document.querySelectorAll("[data-lang]").forEach(button => button.addEventListener("click", () => {
    if (button.dataset.lang === lang) return;
    lang = button.dataset.lang;
    try { localStorage.setItem("lang", lang); } catch { /* private mode */ }
    apply(titleKey);
    onChange?.();
  }));
  apply(titleKey);
}
