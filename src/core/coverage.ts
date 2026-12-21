/**
 * Which high-signal aspects a question asks about (setup, auth, limits, …) and which of them a returned text
 * covers. Compound questions such as "how do I set it up and what are the limits?" often have their answers on
 * different pages: a top-ranked setup guide can look complete while the limits live elsewhere. The coverage
 * signal tells the agent (or read_pages) that part of the question is still unanswered.
 *
 * Both sides are lexical and deliberately conservative: an aspect counts as asked only when the question names
 * it, and as covered only when a line of the returned text carries the kind of evidence an answer needs (for
 * limits and pricing, a figure on the same line). Wording that names a quality rather than a figure ("what
 * limitation applies", "a sharded setup", "how many queries does it cost") does not count as asking.
 */

export const aspects = ["setup", "auth", "limits", "pricing", "prerequisites", "compatibility", "errors"] as const;
export type Aspect = typeof aspects[number];

export interface Coverage {
  coveredAspects: Aspect[];
  uncoveredAspects: Aspect[];
  /** True when at least one aspect the question asks about has no evidence in the text. */
  partial: boolean;
}

/** Question-side wording that names each aspect. */
const asked: Record<Aspect, RegExp> = {
  // Only a request for the steps ("how do I set up…", "how can I install…") asks about setup; "a sharded setup" or
  // "the getting started guide" names a setup without asking how to do it.
  setup: /\bhow (?:do|can|should|would|to)\b[^?,;]{0,40}?\b(?:set(?:ting)? up|install|configure|create|make|deploy|get started|enable|register|add|connect|onboard)\b|\b(?:steps?|guide|instructions) (?:to|for) (?:set(?:ting)? up|install|configur|creat|deploy)|설치(?:하|는|방법)|설정(?:하|방법)|시작하(?:는|려면)|만드(?:는|나|려면)/i,
  auth: /\b(?:auth(?:entication|enticate|orization|orize)?|api[ -]?keys?|access tokens?|bearer|oauth\d?|credentials?|log(?:ging)?[ -]?in|sign(?:ing)?[ -]?in|permissions?)\b|인증|권한|로그인/i,
  limits: /\b(?:limits?|quotas?|rate[ -]?limit\w*|maximum|max(?:imum)? (?:size|number|length|duration)|throttl\w*|timeouts?|caps?|capped)\b|제한|한도|최대/i,
  pricing: /\b(?:pric(?:e|es|ed|ing)|billing|billed|fees?|free tier|free plan|paid plans?|how much (?:does|do|will|is)[^?.]{0,30}\b(?:cost|charge|pay)|charge[sd]? (?:for|per))\b|\$\s?\d|가격|요금/i,
  prerequisites: /\b(?:prerequisites?|requirements?|before (?:i|you|we) (?:begin|start|can)|what do (?:i|you|we) need)\b|사전 준비|필요한 것|요구 사항/i,
  compatibility: /\b(?:deprecat\w*|compatib\w*|supported (?:versions?|platforms?|runtimes?|browsers?)|which versions?|end[ -]of[ -]life|eol|breaking changes?|migrat(?:e|es|ing|ion))\b|호환|지원 버전|지원 중단/i,
  errors: /\b(?:errors?|troubleshoot\w*|fail(?:s|ed|ing|ures?)?|exceptions?|not working)\b|오류|에러|실패/i,
};

// Every repetition next to a digit or a term is bounded ({0,24}, {0,40}): with `*` or `+`, a page line of tens of
// thousands of digits made these tests quadratic (92 s for 80,000 digits). Lines are also cut to maxLine.
const maxLine = 4000;
// A figure: digits, or a number word that counts something ("no more than one message per second").
const figure = /\d|\b(?:one|two|three|four|five|six|seven|eight|nine|ten|twelve|fifteen|twenty|thirty|fifty|hundred|thousand|million|billion)\s+(?:[a-z-]+\s+)?(?:per|requests?|messages?|calls?|minutes?|seconds?|hours?|days?|times?|items?|connections?)\b/i;
// A quantity: a number with a unit or a rate ("128 MB", "5,000 requests per hour", "1,800 seconds", "50/request").
const quantity = /\d[\d,.]{0,24}\s{0,3}(?:%|[kmgtp]i?b\b|bytes?\b|ms\b|s\b|sec|seconds?\b|minutes?\b|hours?\b|days?\b|requests?\b|calls?\b|messages?\b|rows?\b|items?\b|operations?\b|connections?\b|times?\b|per\b|\/|개|건|회|번|초|분|시간|일|바이트|자|[kmgt]?바이트)|\b(?:one|two|three|four|five|six|seven|eight|nine|ten)\s+(?:[a-z-]+\s+)?(?:per|requests?|messages?|calls?)\b/i;
const limitWord = /\blimits?\b|\bquotas?\b|\bmaximum\b|\bmax\b|\bat most\b|\bup to\b|\bno more than\b|\bcap(?:s|ped)?\b|\bthrottl|\btimeouts?\b|\bexceed|제한|한도|최대|최소|까지|이하|초과|넘(?:을|으면|길)/i;
const priceWord = /\b(?:pric|billed|billing|charge|cost|fee|per (?:month|hour|million|gb|request))|요금|가격|비용|과금|청구|수수료|월\s?\d|매월/i;
const money = /\$\s?\d|€\s?\d|₩\s?\d|\b\d[\d.,]{0,24}\s?(?:usd|eur|krw)\b|\d[\d.,]{0,24}\s?(?:원|달러|유로)/i;
// Commands count in code (a fenced block, a "$ " prompt or inline code), and are matched case-sensitively so prose
// that starts with a product name ("Stripe uses rate limiting…") is not a command.
const command = /^\s*(?:\$\s*)?(?:\d+\s*)?(?:npm|npx|pnpm|yarn|pip3?|pipx|brew|apt(?:-get)?|docker|curl|wget|git|wrangler|cf|supabase|vercel|netlify|aws|gcloud|az|kubectl|helm|cargo|deno|bun|uv|poetry|stripe|gh)\s+[a-z@./-]/;
// Inline code counts as a setup step only when the line tells the reader to run it ("Run `npx wrangler deploy`"),
// not when prose mentions a flag in passing.
const inlineCommand = /\b(?:run|execute|type|enter|install|use)\b[^.]{0,60}`(?:npm|npx|pnpm|yarn|pip3?|brew|docker|curl|git|wrangler|cf|supabase|vercel|netlify|aws|gcloud|kubectl|cargo|deno|bun|uv|stripe|gh)\s+[^`]+`/;
// A numbered step that tells the reader to do something ("1. Open the Webhooks tab", "### 1. Create a Slack app").
const step = /^\s*(?:#{1,6}\s*)?(?:\d{1,2}\\?[.)]|step \d+[:.]?)\s+\**(?:create|open|go|click|select|run|install|add|enter|choose|navigate|sign|log|copy|paste|set|configure|deploy|enable|download|name|save|push|initiali[sz]e|use|type|test|replace|register|generate|connect|start|build|write|define|in your)\b/i;
// A sentence that tells the reader what to do ("Create a queue in the dashboard", "Use the Webhooks tab to register
// your endpoint"). It still needs a term of the clause on the same line.
const imperative = /^\s*(?:[-*]\s+)?(?:create|register|open|go to|click|navigate to|install|run|add|configure|set up|enable|sign in|log in|select|copy|use\b[^.]{0,80}\bto (?:create|register|set up|configure|add|install|deploy))\b/i;
// Headings or a title that say the text walks through setup.
const setupContext = /get(?:ting)? started|quick ?start|install|set ?up\b|setup|tutorial|create (?:a|an|your)|your first|deploy|configur|how to|설치|설정|시작하기|빠른 시작|만들기/i;

type Line = { text: string; context: string; fenced: boolean };
type Has = ((text: string) => boolean) & { nearNumber?: (text: string) => boolean; untied?: boolean };
/**
 * When no question word can tie a line to the clause (a Korean question about an English page), the line's
 * headings, table header or page title must name the aspect instead: a bucket fee on a limits page is not the
 * storage price that was asked for.
 */
const aspectContext: Record<Aspect, RegExp> = {
  setup: setupContext,
  auth: /auth|token|api[ -]?key|credential|인증|토큰/i,
  limits: limitWord,
  pricing: /pric|billing|cost|fee|요금|가격|비용/i,
  prerequisites: /prerequisit|requirement|before you begin|필요|사전/i,
  compatibility: /compatib|support|version|migrat|deprecat|호환|지원|버전/i,
  errors: /error|troubleshoot|fail|오류|에러/i,
};
/** Answer-side evidence for one line, given the headings and table header above it and the clause's own terms. */
const evidence: Record<Aspect, (line: Line, term: Has) => boolean> = {
  setup: ({ text, context, fenced }, term) => (((fenced || /^\s*\$\s/.test(text)) && command.test(text)) || inlineCommand.test(text)
    || step.test(text)) && (term(text) || setupContext.test(context)) || (imperative.test(text) && term(text)),
  auth: ({ text }, term) => /\b(?:auth\w*|api[ -]?keys?|access tokens?|tokens?\b|bearer|oauth|credential|secret|x-api-key)|인증|토큰|키를|키는|비밀/i.test(text)
    && term(text),
  limits: ({ text, context }, term) => term(text) && (((quantity.test(text) || !!term.nearNumber?.(text)) && (limitWord.test(text) || limitWord.test(context)))
    || /\b(?:unlimited|no limit|not limited)\b/i.test(text)),
  pricing: ({ text, context }, term) => term(text) && (money.test(text) || (figure.test(text) && priceWord.test(`${text}\n${context}`))
    || /\bfree (?:tier|plan|of charge)\b|\bno (?:additional )?(?:charge|cost)\b/i.test(text)),
  prerequisites: ({ text, context }, term) => /\b(?:prerequisite|requirement|require[sd]?\b|you(?:'ll| will)? need|before you (?:begin|start)|must (?:have|be|install)|make sure)|필요|사전 준비|먼저/i.test(text)
    && (term(text) || term(context)),
  compatibility: ({ text }, term) => /\b(?:deprecat|compatib|supported|unsupported|version \d|v\d+\.|end[ -]of[ -]life|removed in|breaking|migrat|no longer|legacy)|호환|지원(?:하|되|합|중단)|버전|이전/i.test(text)
    && term(text),
  errors: ({ text, context }, term) => /\b(?:error|troubleshoot|fail|exception|status code|retry)\w{0,20}|\b[45]\d\d\b|오류|에러|실패|재시도/i.test(text)
    && (term(text) || term(context)),
};

const stopWords = /^(?:a|an|and|are|as|at|be|by|can|could|do|does|for|from|how|i|if|in|into|is|it|its|me|my|of|on|or|our|so|the|that|this|to|was|we|what|when|where|which|who|why|will|with|would|you|your|much|many|there|any|per|first|get|use|using|should|need|about|each|single|their|them|they|than|then)$/;
const stem = (word: string) => word.length >= 7 ? word.slice(0, 6) : word;
// Words that name an aspect or an action rather than the thing asked about: they cannot tie a line to a clause.
const aspectVocabulary = new Set(["rate", "limit", "limits", "maximum", "max", "quota", "price", "prices", "pricing", "cost", "costs",
  "set", "setup", "create", "make", "add", "deploy", "deploys", "instal", "config", "first", "new", "started", "authen", "auth",
  "enable", "regist", "much"].map(stem));
// Korean particles and endings attached to a word ("요금은", "크기와", "얼마인가요"): page text has the bare word.
const josa = /(?:인가요|인가|입니까|이에요|예요|에서|으로|에게|까지|부터|이나|이랑|하고|은|는|이|가|을|를|의|와|과|도|에|로|만|요)$/;
const koreanStopWords = /^(?:얼마|어떻게|무엇|뭐|어떤|어디|언제|있나|있나요|하나|하나요|되나|되나요|방법|알려|주세요|그리고|또|및)$/;
const hangul = /[\uac00-\ud7a3]/;
const latin = /[a-z]/i;
const termsOf = (text: string) => [...new Set((text.toLowerCase().match(/[\p{L}\p{N}_-]+/gu) ?? [])
  .map(word => hangul.test(word) && word.length > 1 ? word.replace(josa, "") || word : word)
  .filter(word => (hangul.test(word) ? word.length >= 2 && !koreanStopWords.test(word) : word.length >= 3 && !stopWords.test(word)))
  .map(word => hangul.test(word) ? word : stem(word)))];

/**
 * Terms that tie a line to one aspect of the question: the words of the clauses that ask about it ("what is the
 * memory limit per Worker" → memory, worker), without words shared with clauses about other aspects and without
 * the aspect's own trigger words. Lines must carry one of them, so a limits page that mentions "configure" does
 * not count as a setup answer and a setup guide's "LIMIT 10" query does not count as a limits answer.
 */
function aspectTerms(query: string, wanted: readonly Aspect[]) {
  // A clause that names no aspect continues the one before it ("How do I create | and deploy my first Worker").
  const clauses: { aspects: Aspect[]; terms: string[] }[] = [];
  for (const part of query.split(/\s*(?:[,;?]|\band\b|\bplus\b|\balso\b)\s*/i).filter(Boolean)) {
    const clause = { aspects: queryAspects(part), terms: termsOf(part) };
    const previous = clauses.at(-1);
    if (!clause.aspects.length && previous) previous.terms.push(...clause.terms);
    else clauses.push(clause);
  }
  const all = termsOf(query);
  // One aspect: every clause is about it ("How many jobs fit in a block, and can that cap be raised?").
  if (wanted.length === 1) return new Map([[wanted[0], all.filter(term => !asked[wanted[0]].test(term) && !aspectVocabulary.has(term))]]);
  return new Map(wanted.map(aspect => {
    const own = clauses.filter(c => c.aspects.includes(aspect)).flatMap(c => c.terms);
    const others = new Set(clauses.filter(c => c.aspects.some(a => a !== aspect)).flatMap(c => c.terms));
    const notTrigger = (term: string) => !asked[aspect].test(term) && !aspectVocabulary.has(term);
    const specific = own.filter(term => !others.has(term) && notTrigger(term));
    const ownTerms = own.filter(notTrigger);
    const fallback = ownTerms.length ? ownTerms : all.filter(notTrigger);
    // One specific term is a thin tie (it may be the product name, which every line carries): keep the clause's
    // shared terms too. The matcher drops page-wide terms whenever a rarer one is left.
    return [aspect, [...new Set(specific.length >= 2 ? specific : [...specific, ...fallback])]] as const;
  }));
}

const termPattern = (term: string) => new RegExp(`(?<![\\p{L}\\p{N}])${term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`, "iu");

/**
 * A test for "the line carries a term of this clause". Terms in the page title, or on a fifth or more of the
 * text's lines, describe the whole page ("Stripe", "message" on a messaging page): a line needs one of the other
 * terms, or two of these when the clause has nothing else.
 */
function matcher(terms: readonly string[], lines: Line[], title: string): Has {
  const any = (untied = false) => Object.assign(() => true, { nearNumber: (text: string) => /\d/.test(text), untied });
  if (!terms.length) return any();
  // A Korean question about an English page (or the other way round): words in a script the text never uses
  // cannot tie a line to the clause. Without them the clause is tied by its remaining terms, or by none.
  const all = `${title}\n${lines.map(line => line.text).join("\n")}`;
  const usable = terms.filter(term => !(hangul.test(term) && !hangul.test(all)) && !(latin.test(term) && !hangul.test(term) && !latin.test(all)));
  const dropped = usable.length < terms.length;
  if (!usable.length) return any(true);
  terms = usable;
  // "up to 20 escalation rules": a number within three words of a term of the clause.
  const alternatives = terms.map(t => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|");
  const near = new RegExp(`\\d[\\d,.]{0,24}\\s{1,3}(?:\\S{1,40}\\s{1,3}){0,2}?(?:${alternatives})|(?:${alternatives})\\S{0,40}\\s{1,3}(?:\\S{1,40}\\s{1,3}){0,2}?\\d`, "iu");
  const nearNumber = (text: string) => near.test(text);
  const filled = lines.filter(line => line.text.trim());
  const patterns = terms.map(term => ({ term, pattern: termPattern(term) }));
  const weak = new Set(patterns.filter(({ pattern }) => pattern.test(title)
    || filled.filter(line => pattern.test(line.text)).length >= Math.max(3, 0.2 * filled.length)).map(p => p.term));
  const strong = patterns.filter(p => !weak.has(p.term));
  // After dropping the question's own-language words, page-wide words (the product name) are all that is left.
  if (dropped && !strong.length) return any(true);
  if (strong.length) return Object.assign((text: string) => strong.some(p => p.pattern.test(text)), { nearNumber });
  const need = Math.min(2, patterns.length);
  return Object.assign((text: string) => patterns.filter(p => p.pattern.test(text)).length >= need, { nearNumber });
}

const tied = (aspect: Aspect, line: Line, term: Has) =>
  evidence[aspect](line, term) && (!term.untied || aspectContext[aspect].test(line.context));

/** Lines with the headings above them (and a table's header row) as context. */
function linesOf(text: string, title = ""): Line[] {
  const headings: string[] = [];
  let header = "";
  let fenced = false;
  const out: Line[] = [];
  for (const raw of text.split("\n")) {
    if (/^\s*(?:```|~~~)/.test(raw)) { fenced = !fenced; continue; }
    const heading = !fenced && /^(#{1,6})\s+(.*)$/.exec(raw);
    if (heading) {
      headings.length = heading[1].length - 1;
      headings[heading[1].length - 1] = heading[2];
    }
    if (/^\s*\|/.test(raw)) { if (!header) header = raw; } else header = "";
    // Link targets ("](/docs/en/api/messages/…)") and HTML tags are not text a reader sees.
    const text = raw.slice(0, maxLine).replace(/\]\([^)\s]{0,500}\)/g, "]").replace(/<[^<>]{1,500}>/g, " ");
    out.push({ text, context: [title, ...headings.filter(Boolean), header].join("\n"), fenced });
  }
  return out;
}

/** The aspects a question names, in a fixed order. */
export function queryAspects(query: string): Aspect[] {
  return aspects.filter(aspect => asked[aspect].test(query));
}

/** Of the aspects the question names, those with evidence in the text. `title` adds the page title as context. */
export function textAspects(query: string, text: string, title = ""): Aspect[] {
  const wanted = queryAspects(query);
  if (!wanted.length) return [];
  const terms = aspectTerms(query, wanted);
  const lines = linesOf(text, title);
  return wanted.filter(aspect => {
    const term = matcher(terms.get(aspect) ?? [], lines, title);
    return lines.some(line => tied(aspect, line, term));
  });
}

/** For each covered aspect, the first line that counted as evidence (for debugging and evals). */
export function evidenceLines(query: string, text: string, title = ""): Partial<Record<Aspect, string>> {
  const wanted = queryAspects(query);
  const terms = aspectTerms(query, wanted);
  const lines = linesOf(text, title);
  return Object.fromEntries(wanted.flatMap(aspect => {
    const term = matcher(terms.get(aspect) ?? [], lines, title);
    const hit = lines.find(line => tied(aspect, line, term));
    return hit ? [[aspect, hit.text.trim().slice(0, 160)]] : [];
  }));
}

/** The terms each aspect's evidence must carry (for debugging and evals). */
export const termsFor = (query: string) => Object.fromEntries(aspectTerms(query, queryAspects(query)));

/** Coverage of the question's aspects by a text, or undefined when the question names none. */
export function coverageFor(query: string, text: string, title = ""): Coverage | undefined {
  const wanted = queryAspects(query);
  if (!wanted.length) return undefined;
  return coverageOf(wanted, textAspects(query, text, title));
}

export function coverageOf(wanted: readonly Aspect[], covered: readonly Aspect[]): Coverage {
  const uncovered = wanted.filter(aspect => !covered.includes(aspect));
  return { coveredAspects: wanted.filter(aspect => covered.includes(aspect)), uncoveredAspects: uncovered, partial: uncovered.length > 0 };
}
