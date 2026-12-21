#!/usr/bin/env node
import { existsSync, realpathSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import pricing from "../../config/pricing.json" with { type: "json" };
import { analyze, countTokens, type AnalyzeOptions, type XRayReport } from "../core/analyzer.js";
import { coverageFor, coverageOf, queryAspects, textAspects, type Aspect } from "../core/coverage.js";

const stopWord = /^(?:a|an|and|are|as|at|be|by|can|could|do|does|for|from|how|if|in|is|it|of|on|or|the|that|to|was|were|what|when|where|whether|which|who|why|with)$/;
const words = (text: string) => text.match(/[\p{L}\p{N}_]+/gu) ?? [];
// A Korean particle or ending on a question word ("R2의", "크기와", "요금은") hides the word the page uses.
const koreanEnding = /(?<=[\p{L}\p{N}])(?:인가요|인가|입니까|이에요|예요|에서|으로|에게|까지|부터|이나|하고|은|는|이|가|을|를|의|와|과|도|에|로|만|요)$/u;
const queryWords = (text: string) => [...new Set(words(text).map(word => /[\uac00-\ud7a3]$/.test(word) ? word.replace(koreanEnding, "") : word))]
  .filter(word => word.length > 1 && !stopWord.test(word));
const querySynonyms = new Map<string, string[]>([
  ["accessibility", ["accessible"]],
  ["behavior", ["conduct", "reluctant"]],
  ["change", ["alter", "unless", "otherwise", "decided"]],
  ["browser", ["user", "agent"]],
  ["cancel", ["abort", "cancellation"]],
  ["caveat", ["depending", "defined", "definition"]],
  ["choose", ["decide", "select"]],
  ["concern", ["caveat", "issue", "pitfall"]],
  ["effect", ["impact", "runtime", "behavior"]],
  ["evaluate", ["examine"]],
  ["field", ["attribute"]],
  ["prevent", ["fail", "block", "stop"]],
  ["suitable", ["appropriate"]],
  ["stimulate", ["spur", "boost"]],
  ["stimulating", ["spur", "boost"]],
]);
/** A short English stem for word-start matching ("tests" → "test", "running" → "run", "studies" → "stud"). */
export function stemOf(word: string) {
  if (!/^[a-z]+$/.test(word) || word.length < 5) return undefined;
  const stem = word.replace(/(?:ing|ed|ies|es|s)$/, "").replace(/(.)\1$/, "$1");
  return stem.length >= 4 && stem !== word ? stem : undefined;
}
const termsFor = (text: string) => {
  return [...new Set(queryWords(text).flatMap(word => [word, ...(querySynonyms.get(word) ?? [])]))];
};
const entityTermsFor = (text: string) => [...new Set(words(text)
  .filter(word => (/\p{Lu}/u.test(word) || /\p{N}/u.test(word)) && !stopWord.test(word.toLowerCase()))
  .map(word => word.toLowerCase()))];
const phrasesFor = (text: string) => {
  const tokens = words(text.toLowerCase());
  return [...new Set(tokens.slice(0, -1).flatMap((word, index) =>
    word.length > 1 && !stopWord.test(word)
      && tokens[index + 1].length > 1 && !stopWord.test(tokens[index + 1])
      ? [`${word} ${tokens[index + 1]}`] : []))];
};

type Section = XRayReport["sections"][number];
type Scored = { section: Section; score: number };

function search(report: XRayReport, term: string) {
  return rankSections(report, term).map(s => s.section);
}

export function rankSections(report: XRayReport, term: string): Scored[] {
  if (!term) return report.sections.map((section, i) => ({ section, score: report.sections.length - i }));
  const query = term.trim().toLowerCase();
  const asksForSources = /\b(?:references?|sources?|citations?|bibliography)\b/.test(query);
  const literal = [
    ...report.sections.filter(s => s.heading.toLowerCase().includes(query)),
    ...report.sections.filter(s => !s.heading.toLowerCase().includes(query) && s.markdown.toLowerCase().includes(query)),
  ];
  if (literal.length) return literal.map((section, i) => ({ section, score: 100 + literal.length - i }));
  // Natural-language fallback: rare question terms distinguish sections better than page-wide terms.
  const terms = termsFor(query);
  const entityTerms = entityTermsFor(term);
  const phrases = phrasesFor(query);
  const searchable = report.sections.filter(section => asksForSources
    || !/^(?:references?|sources?|further reading|external links|bibliography)\b/i.test(section.heading.trim())
    || (section.tokenCount <= 8000 && entityTerms.some(word => section.markdown.toLowerCase().includes(word))));
  const scores = searchable.map(section => ({ section, title: section.heading.toLowerCase(),
    body: section.markdown.toLowerCase(), score: 0 }));
  for (const word of terms) {
    // "tests" should find "test-port" and "running" should find "run": a stem also matches at a word start.
    const stem = stemOf(word);
    const stemAt = stem ? new RegExp(`(?<![\\p{L}\\p{N}])${stem}`, "u") : undefined;
    const has = (text: string) => text.includes(word) || !!stemAt?.test(text);
    const hits = scores.filter(s => has(s.body) || has(s.title));
    const weight = Math.log(1 + scores.length / (1 + hits.length));
    for (const hit of hits) hit.score += weight * (has(hit.title) ? 2 : 1);
    // The top-level page introduction often defines the named API and its limits.
    const intro = scores.find(s => s.section.level === 1 && s.title.includes(word));
    if (intro && report.title.toLowerCase().includes(word)) intro.score += 2 * weight;
  }
  for (const word of entityTerms) {
    const hits = scores.filter(s => s.body.includes(word) || s.title.includes(word));
    const weight = Math.log(1 + scores.length / (1 + hits.length));
    for (const hit of hits) hit.score += 3 * weight;
  }
  for (const phrase of phrases) {
    const hits = scores.filter(s => s.body.includes(phrase) || s.title.includes(phrase));
    const weight = Math.log(1 + scores.length / (1 + hits.length));
    for (const hit of hits) hit.score += 3 * weight;
  }
  return scores.filter(s => s.score > 0).sort((a, b) => b.score - a.score)
    .map(({ section, score }) => ({ section, score }));
}

const backMatter = /^(?:references?|sources?|notes|citations|further reading|external links|see also|bibliography)\b/i;
const referenceMatter = /^(?:references?|sources?|citations?|further reading|external links|bibliography)\b/i;
const referenceIntent = /\b(?:references?|citations?|cite|cited|bibliograph(?:y|ies)|external links|further reading)\b|\bsources?\b.{0,24}\b(?:list|include|provide|give|name|identify|link)\b|\b(?:list|include|provide|give|name|identify|link)\b.{0,24}\bsources?\b|출처|참고\s*문헌|인용|외부\s*링크/i;
// Recirculation widgets that extraction keeps as headings but readers do not count as article sections.
const recirculation = /^(?:recommended(?: stories| for you| reading| articles| posts| content)?$|related\b|more (?:from|in|on|stories)\b|most (?:popular|read|viewed)|top stories|read (?:more|next)|you (?:may|might) also like|trending|(?:other )?articles of interest|other articles)\b/i;
// "More on DTypes" is an article section and "More on Collaboration" a block of links to other posts: a
// recirculation heading counts as a widget only when its text is mostly links or a few words.
function linkBlock(markdown: string) {
  const body = markdown.split("\n").filter(line => !/^#{1,6}\s/.test(line)).join(" ");
  const linked = [...body.matchAll(/\[([^\]]*)\]\([^)]*\)/g)].reduce((n, m) => n + m[1].length, 0);
  const visible = body.replace(/\]\([^)]*\)/g, "]").replace(/[\[\]#*_`|>-]/g, "").replace(/\s+/g, " ").trim();
  return visible.split(" ").filter(Boolean).length < 40 || linked >= 0.4 * visible.length;
}
// A contents heading is excluded on its own; at H1 it may sit above every real section of the page.
const contentsHeading = /^(?:contents|table of contents|on this page|in this article)\b/i;
const pageChromeHeading = /^(?:topics|contents|table of contents|on this page|in this article|submit correction|help improve (?:mdn|this (?:page|article|site|doc(?:ument(?:ation)?)?))|was this (?:page|article) helpful|about us|legal disclaimer|most read|popular(?: stories| articles)?|related (?:stories|articles|content))\b/i;
const baseHeading = (heading: string) => heading.replace(/ \(\d+\/\d+\)$/, "");

// Docs sites append a "#" permalink to headings (`## Stream[#](#stream)`); it is not part of the title.
const anchorHeading = /^#{1,6}[ \t].*\[#\]\(#[^)]*\)[ \t]*$/;
// A heading that is nothing but a link to another page, as on "more posts" cards.
const linkCardHeading = /^#{1,6}[ \t]+(?:\*\*)?\[[^\]]+\]\((?:https?:)?\/[^)#][^)]*\)(?:\*\*)?[ \t]*$/;

function headingGroups(sections: Section[]) {
  const groups: { heading: string; level: Section["level"]; parts: Section[] }[] = [];
  for (const section of sections) {
    let heading = baseHeading(section.heading).trim();
    if (anchorHeading.test(section.markdown.split("\n", 1)[0])) heading = heading.replace(/\s*#$/, "");
    const previous = groups.at(-1);
    // A table (level 0), or a later part of a long section (no H1–H3 line of its own), belongs to the heading
    // it sits under, so split parts stay one section even when only the first part shows a "#" permalink.
    const continues = !/^#{1,3}[ \t]/.test(section.markdown);
    if (previous && (section.level === 0 || continues || (previous.heading === heading && previous.level === section.level))) {
      previous.parts.push(section);
    } else groups.push({ heading, level: section.level, parts: [section] });
  }
  return groups;
}

const ordinals: Record<string, number> = { first: 1, second: 2, third: 3, fourth: 4, fifth: 5, sixth: 6, seventh: 7,
  eighth: 8, ninth: 9, tenth: 10, 첫: 1, 한: 1, 두: 2, 세: 3, 네: 4, 다섯: 5, 여섯: 6, 일곱: 7, 여덟: 8, 아홉: 9, 열: 10 };
// Korean nouns may carry a particle (단계는, 항목이) but must not be a prefix of another word (장점, 행동).
const ko = (nouns: string) => new RegExp(`^(?:${nouns})(?:은|는|이|가|을|를|의|에|에는|에서|에서는|으로|로|도|만|까지)?$`);
const structureOf: [RegExp, Structure][] = [
  [/^rows?$/, "table"], [ko("행|줄"), "table"],
  [/^(?:sections?|headings?|chapters?)$/, "section"], [ko("섹션|절|챕터"), "section"],
  [/^paragraphs?$/, "paragraph"], [ko("문단|단락"), "paragraph"],
  [/^(?:items?|steps?|bullets?|points?|entries|entry|rules?|tips?|options?|questions?|reasons?|warnings?|signs?|requirements?|recommendations?|actions?|assumptions?|examples?|principles?|factors?|benefits?|features?|guidelines?|criteria|criterion|risks?|lessons?|takeaways?|bullet-points?)$/, "list"],
  [ko("항목|단계|규칙|팁|조건|이유|질문"), "list"],
];
type Structure = "list" | "table" | "section" | "paragraph";
// fromEnd: the index counts back from the end ("third-from-last" is index 3, fromEnd). title: the page title the
// question names ("after the page title \"Seat Belts\""), which marks where counting starts.
export type Positional = { index: number | "last"; structure: Structure; ordered: boolean; headingLevel?: 1 | 2 | 3 | 4 | 5 | 6;
  contents?: "include" | "exclude" | "unclear"; fromEnd?: true; title?: string; skipReferences?: true };
// "Leaving out the references", "not counting the bibliography": reference sections are not counted.
const skipsReferences = /\b(?:leav(?:e|ing) out|exclud(?:e|ing)|ignor(?:e|ing)|not counting|apart from|aside from|other than|setting aside|skipping|without)\b[^?.;]{0,40}?\b(?:references?|sources|bibliography|citations|notes)\b/;
const fromEndWords = /^\s*-?\s*(?:from|to)[\s-]+(?:the\s+)?(?:last|end|bottom)\b/;
const namedTitle = /\b(?:page|article|post|document|guide)\s+title\s*,?\s*(?:of\s+)?["“'‘]([^"”'’]{2,120})["”'’]/i;
/** Position in a list counted from the start: "last" and fromEnd indexes count back from its end. */
export function positionIn<T>(items: readonly T[], intent: Pick<Positional, "index" | "fromEnd">) {
  const at = intent.index === "last" ? items.length : intent.fromEnd ? items.length - intent.index + 1 : intent.index;
  return at >= 1 && at <= items.length ? at : undefined;
}

// Whether a section-order question counts the page's table of contents, which is otherwise left out as chrome.
const tocWord = String.raw`(?:table of contents|contents|toc)\b(?!\s+of\b)`;
const includeToc = new RegExp(String.raw`(?<!\b(?:not|without|no longer)\s)\b(?:count(?:s|ed|ing)?|includ(?:e|es|ed|ing)|treat(?:s|ed|ing)?)\b[^.?;]{0,30}\b${tocWord}`);
const excludeToc = new RegExp(String.raw`\b(?:exclud\w*|ignor\w*|not count\w*|without count\w*|skip\w*|other than|besides|apart from)\b[^.?;]{0,30}\b${tocWord}`);
const mentionsToc = /\b(?:table of contents|toc)\b|\bcontents\s+(?:heading|section|block|list|box)\b/;
function contentsRule(text: string): Positional["contents"] {
  const include = includeToc.test(text);
  const exclude = excludeToc.test(text);
  if (include && exclude) return "unclear";
  if (include) return "include";
  if (exclude) return "exclude";
  return mentionsToc.test(text) ? "unclear" : undefined;
}
const levelWords: Record<string, 1 | 2 | 3> = { one: 1, two: 2, three: 3, "1": 1, "2": 2, "3": 3, first: 1, second: 2, third: 3 };

export function positionalIntent(query: string): Positional | undefined {
  const text = query.toLowerCase();
  const structure = (word: string) => /^h[1-6]$/.test(word) ? "section"
    : structureOf.find(([pattern]) => pattern.test(word))?.[1];
  const ordered = /\b(?:numbered|ordered|step)\b|번호|단계/.test(text);
  const ordinalWord = /\b(first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|last|final|penultimate|(\d{1,2})(?:st|nd|rd|th))\b/gu;
  for (const match of text.matchAll(ordinalWord)) {
    const index: number | "last" = match[2] ? Number(match[2]) : match[1] === "last" || match[1] === "final" ? "last"
      : match[1] === "penultimate" ? 2 : ordinals[match[1]];
    let after = text.slice(match.index + match[0].length);
    // "third-from-last H2", "second to last step", "penultimate section" count back from the end.
    const back = fromEndWords.exec(after);
    if (back) after = after.slice(back[0].length);
    const fromEnd = (!!back && typeof index === "number") || match[1] === "penultimate";
    // "last top-level section", "fourth data row": the noun may follow up to three words (hyphens split).
    // "Second-level section" names a heading level, not the second section; "last level-two section" does not.
    if (/^[\s-]*level\b(?![\s-]*(?:one|two|three|four|five|six|[1-6])\b)/.test(after)) continue;
    // "last top-level (H2) section": parentheses do not end the noun phrase.
    const following = (after.match(/^[\s\p{L}\p{N}()-]*/u)?.[0].match(/[\p{L}\p{N}]+/gu) ?? []).slice(0, 5);
    // "Looking only at the top-level sections, what is the heading of the last one": "one" takes the noun before it.
    const earlier = following[0] === "one" ? (text.slice(0, match.index).match(/[\p{L}\p{N}]+/gu) ?? []).reverse().map(structure).find(Boolean) : undefined;
    const kind = following.map(structure).find(Boolean) ?? earlier;
    // "Counting from the first one below the title": where counting starts, not the section wanted.
    if (kind === "section" && /\b(?:from|starting (?:at|with|from))\s+(?:the\s+)?$/.test(text.slice(0, match.index))) continue;
    // "Counting the table of contents as the first H2", "counting the introduction as the first section": that
    // ordinal says how to count, not which section is wanted.
    if (kind === "section" && (/\b(?:table of contents|contents|toc)\s+(?:as|is)\s+(?:the\s+)?$/.test(text.slice(0, match.index))
      || /\bcounting\b[^,.;?]{0,80}\bas\s+(?:the\s+)?$/.test(text.slice(0, match.index)))) continue;
    if (kind) {
      const heading = following.find(word => /^h[1-6]$/.test(word));
      // Only wording before the noun ("sixth level-two section") names its level; "at the first level" does not.
      const level = /\blevel (one|two|three|[123])\b|\b(first|second|third) level\b/
        .exec(following.slice(0, following.findIndex(word => structure(word))).join(" "));
      const headingLevel = heading ? Number(heading[1]) as Positional["headingLevel"]
        : kind === "section" && level ? levelWords[level[1] ?? level[2]] : undefined;
      const contents = kind === "section" ? contentsRule(text) : undefined;
      const title = kind === "section" ? namedTitle.exec(query)?.[1].trim() : undefined;
      const skipReferences = kind === "section" && skipsReferences.test(text);
      return { index, structure: kind, ordered, ...(fromEnd ? { fromEnd: true as const } : {}),
        ...(headingLevel ? { headingLevel } : {}), ...(contents ? { contents } : {}), ...(title ? { title } : {}),
        ...(skipReferences ? { skipReferences: true as const } : {}) };
    }
    // "second of the three assumptions", "listed second among the states", "named third".
    const before = text.slice(0, match.index);
    if ((/\bthe\s+$/.test(before) && /^\s+(?:of|among)\s+(?:the\s+)?(?:\w+\s+){0,4}?\p{L}+s\b/u.test(after))
      || /\b(?:listed|named|mentioned|given|shown|appears?)\s+$/.test(before)) {
      return { index, structure: "list", ordered, ...(fromEnd ? { fromEnd: true as const } : {}) };
    }
  }
  const numbered = /\b(item|step|row|section|rule|tip|point|option)\s+(?:#|no\.?\s*)?(\d{1,2})\b(?![.\d])/.exec(text);
  if (numbered) return { index: Number(numbered[2]), structure: structure(numbered[1])!, ordered: true };
  const korean = /(?:(첫|한|두|세|네|다섯|여섯|일곱|여덟|아홉|열|\d{1,2})\s*번째|마지막)/.exec(text);
  if (korean) {
    const kind = (text.slice(korean.index).match(/[\p{L}]+/gu) ?? []).map(structure).find(Boolean);
    if (kind) return { index: korean[1] ? ordinals[korean[1]] ?? Number(korean[1]) : "last", structure: kind, ordered };
  }
  return undefined;
}

const pageNoun = String.raw`(?:page|article|tutorial|guide|post|document|doc|fact ?sheet|explainer|announcement|release notes|entry|essay|chapter|lesson|write-?up)`;
const wholePage = new RegExp(String.raw`\b(?:this|the)\s+(?:[\w.-]+\s+){0,3}?${pageNoun}\b.{0,60}\b(?:as a whole|overall)\b|\bwhole\s+${pageNoun}\b`, "i");
const pageReference = new RegExp(String.raw`\b(?:this|the)\s+(?:[\w.-]+\s+){0,3}?${pageNoun}\b`, "i");
// A request to "explain … as a whole" wants the whole thing, whatever the page is called; "Which section
// describes the economy as a whole?" is a lookup, so the request has to open the question.
const explainWhole = /^\s*(?:(?:how\s+(?:would|could|should|do|can)\s+(?:you|I|we)|(?:can|could|would)\s+you|please)\s+)?(?:explain|describe|summari[sz]e|recap|walk\s+(?:\w+\s+)?through)\b[^?]{0,120}\bas a whole\b/i;

export function summaryIntent(query: string) {
  // Whole-page requests only; "Summary of Economic Projections" or "overview table" are ordinary lookups.
  const questionClauses = query.match(/\b(?:what|how|why|which|where|when|who)\b/gi)?.length ?? 0;
  return /\b(?:summari[sz]e|tl;?dr|gist of|main (?:points|ideas|takeaways|arguments)|key (?:points|takeaways))\b|\b(?:give|provide|write)\b.{0,12}\b(?:summary|overview)\b|\b(?:summary|overview) of (?:this|the) (?:page|article|post|document|doc)\b|\bhow (?:does|do) (?:the|this) (?:page|article|tutorial|guide|post|document) (?:guide|walk|take|lead|turn|move|progress|build)s?\b|요약|개요|핵심\s*(?:내용|정리|요점)|전체\s*내용/i
    .test(query) || wholePage.test(query) || explainWhole.test(query) || (pageReference.test(query) && questionClauses >= 4);
}

/** Questions whose accuracy needs the whole page: Nth list item or table row, and whole-page summaries. */
export function fullPageIntent(query: string) {
  const position = positionalIntent(query);
  return position ? position.structure !== "section" : summaryIntent(query);
}

function structureCounts(markdown: string) {
  const lines = markdown.split("\n");
  return {
    items: lines.filter(line => /^ {0,3}(?:[-*+]|\d+[.)])\s+\S/.test(line)).length,
    orderedItems: lines.filter(line => /^ {0,3}\d+[.)]\s+\S/.test(line)).length,
    rows: Math.max(0, lines.filter(line => /^\|.*\|$/.test(line)).length - 2) + (markdown.match(/<tr\b/gi)?.length ?? 0),
  };
}

/** Sections that answer "the Nth item/row/section", ranked by topic words, with earlier chunks kept for numbering. */
function rankPositional(report: XRayReport, query: string, intent: Positional): Section[] | undefined {
  const body = report.sections.filter(s => !backMatter.test(s.heading.trim()) && !recirculation.test(baseHeading(s.heading).trim()));
  const groups = [...new Map(body.map(s => [baseHeading(s.heading), body.filter(b => baseHeading(b.heading) === baseHeading(s.heading))])).values()];
  if (intent.structure === "section") {
    if (intent.contents === "unclear") return undefined;
    const top = topLevelSections(report, intent);
    const at = positionIn(top, intent);
    const pick = at ? top[at - 1] : undefined;
    // An unmentioned contents heading before the target may or may not be counted: send the page rather than guess.
    if (!pick || (top.contentsAt >= 0 && pick.at > top.contentsAt)) return undefined;
    return pick.parts;
  }
  const topic = new Map(rankSections(report, query).map(({ section, score }) => [section.id, score]));
  const need = intent.index === "last" ? 1 : intent.index;
  const candidates = body.map(section => {
    const counts = structureCounts(section.markdown);
    const available = intent.structure === "table" ? counts.rows
      : intent.structure === "paragraph" ? section.markdown.split(/\n\s*\n/).filter(p => /^[^#|>\-*\d<`]/.test(p.trim())).length
      : intent.ordered && counts.orderedItems ? counts.orderedItems : counts.items;
    return { section, available, ordered: counts.orderedItems > 0, topic: topic.get(section.id) ?? 0 };
  }).filter(c => c.available >= need);
  if (!candidates.length) return undefined;
  const bonus = 0.5 * Math.max(1, ...candidates.map(c => c.topic));
  const ranked = candidates
    .map(c => ({ ...c, score: c.topic + (intent.ordered && c.ordered ? bonus : 0) }))
    .sort((a, b) => b.score - a.score || report.sections.indexOf(a.section) - report.sections.indexOf(b.section));
  const out: Section[] = [];
  for (const { section } of ranked) {
    const parts = report.sections.filter(s => baseHeading(s.heading) === baseHeading(section.heading));
    for (const part of parts.slice(0, parts.indexOf(section) + 1)) if (!out.includes(part)) out.push(part);
  }
  return out;
}

const plain = (text: string) => text
  .replace(/\[\\\[[^\]]*\\\]\]\([^)]*\)/g, "")
  .replace(/\\\[Image description:[^\]]*\\\]/g, "")
  .replace(/!?\[([^\]]*)\]\((?:[^()\s]|\([^()\s]*\))*(?:\s+"[^"]*")?\)/g, "$1")
  .replace(/\\([\[\]()*_#])/g, "$1");
const sentences = (text: string) => text.replace(/\s+/g, " ").trim().split(/(?<=[.!?。])\s+(?=[\p{Lu}\p{Lo}\d"(])/u);

/**
 * Condensed page for whole-page questions: every section heading in page order with its opening blocks.
 * Budget is shared across sections (square-root weighted) so long sections cannot crowd out short ones.
 */
export function digestFor(report: XRayReport, maxTokens: number) {
  const body = report.sections.filter(s => !backMatter.test(baseHeading(s.heading).trim()) && !recirculation.test(baseHeading(s.heading).trim()));
  const groups = [...new Map(body.map(s => [baseHeading(s.heading), body.filter(b => baseHeading(b.heading) === baseHeading(s.heading))])).values()]
    .map(parts => parts.map(p => p.markdown).join("\n\n").split(/\n\s*\n/).map(b => b.trim()).filter(Boolean)
      .map(block => /^(?:\||<table|```|~~~)/i.test(block) ? block : plain(block)).filter(Boolean));
  const note = `Condensed page "${report.title}": the opening text of every section, in page order.`;
  const sizes = groups.map(blocks => countTokens(blocks.join("\n\n")));
  const budget = Math.max(0, maxTokens - countTokens(note) - 2 * groups.length);
  const share = sizes.map(() => 0);
  let open = sizes.map((_, i) => i);
  let left = budget;
  while (open.length && left > 0) {
    const weight = open.reduce((sum, i) => sum + Math.sqrt(sizes[i]), 0);
    const round = left;
    for (const i of open) share[i] += Math.floor(round * Math.sqrt(sizes[i]) / weight);
    left = budget - share.reduce((sum, value, i) => sum + Math.min(value, sizes[i]), 0);
    const next = open.filter(i => share[i] < sizes[i]);
    if (next.length === open.length && left === round) break;
    open = next;
  }
  const out: string[] = [];
  groups.forEach((blocks, i) => {
    let used = 0;
    for (const block of blocks) {
      const cost = countTokens(block) + 1;
      if (block.startsWith("#") || used + cost <= share[i]) {
        out.push(block);
        used += cost;
        continue;
      }
      // Fill what is left of this section's share with whole sentences of the next block, then stop.
      const kept: string[] = [];
      if (!/^(?:\||<table|```|~~~)/i.test(block)) {
        for (const sentence of sentences(block)) {
          if (used + countTokens([...kept, sentence].join(" ")) + 1 > share[i]) break;
          kept.push(sentence);
        }
      }
      if (kept.length) out.push(kept.join(" "));
      break;
    }
  });
  const digest = `${note}\n\n${out.join("\n\n")}`;
  if (countTokens(digest) <= maxTokens) return digest;
  let low = 0;
  let high = digest.length;
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    if (countTokens(digest.slice(0, mid)) <= maxTokens) low = mid;
    else high = mid - 1;
  }
  return digest.slice(0, low);
}

export function summaryBodyMarkdown(report: XRayReport) {
  return report.sections.filter(section => !referenceMatter.test(baseHeading(section.heading).trim()))
    .map(section => section.markdown).join("\n\n");
}

const titleKey = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
function sameAsTitle(heading: string, title: string) {
  const key = titleKey(heading);
  return !!key && [title, ...title.split(/\s+[|–—-]\s+|:\s+/)].some(part => titleKey(part) === key);
}

/** Top-level article headings in source order, excluding common navigation and feedback blocks. */
function topLevelSections(report: XRayReport, intent: Pick<Positional, "headingLevel" | "contents" | "title" | "skipReferences">) {
  const requestedLevel = intent.headingLevel;
  const groups = headingGroups(report.sections);
  const excluded = new Set<number>();
  const countsContents = (heading: string) => intent.contents === "include" && /^(?:contents|table of contents)\b/i.test(heading);
  // "Below the page title": a site banner heading placed before the H1 is not an article section.
  // A title the question names ("after the page title \"Seat Belts\"") is where counting starts, at whatever level.
  const named = intent.title ? groups.findIndex(group => titleKey(group.heading) === titleKey(intent.title!)) : -1;
  const title = named >= 0 ? named : groups.findIndex(group => group.level === 1);
  for (let i = 0; i < title; i++) if (groups[i].level > 1 || named >= 0) excluded.add(i);
  if (named >= 0) excluded.add(named);
  for (let i = 0; i < groups.length; i++) {
    if (countsContents(groups[i].heading)) continue;
    if (contentsHeading.test(groups[i].heading)) { excluded.add(i); continue; }
    const widget = recirculation.test(groups[i].heading) && linkBlock(groups[i].parts.map(part => part.markdown).join("\n"));
    if (!pageChromeHeading.test(groups[i].heading) && !widget
      && !(intent.skipReferences && referenceMatter.test(groups[i].heading))) continue;
    const level = groups[i].level;
    for (let j = i; j < groups.length && (j === i || groups[j].level > level); j++) excluded.add(j);
  }
  // Teaser cards for other posts after the article ("## [Other post](https://…)", at least two in a row at the
  // end of the page) are recommendations, not article sections.
  let cardStart = groups.length;
  while (cardStart > 0 && linkCardHeading.test(groups[cardStart - 1].parts[0].markdown.split("\n", 1)[0])) cardStart--;
  if (groups.length - cardStart >= 2) for (let i = cardStart; i < groups.length; i++) excluded.add(i);
  const kept = groups.filter((_, i) => !excluded.has(i));
  const levels = kept.map(group => group.level).filter(level => level > 1);
  // Pages such as the SQLite docs number their sections as H1s ("# 1. Syntax", "# 4. Constraint enforcement")
  // under a <title> with no H1 of its own: three or more H1s (other than one repeating the title) are the sections.
  const sectionH1s = kept.filter(group => group.level === 1 && !sameAsTitle(group.heading, report.title));
  let top = requestedLevel ?? (sectionH1s.length >= 3 ? 1 : levels.length ? Math.min(...levels) : 1);
  if (!requestedLevel && sectionH1s.length >= 3) kept.forEach(group => {
    if (group.level === 1 && sameAsTitle(group.heading, report.title)) excluded.add(groups.indexOf(group));
  });
  // Without an H1, a lone top heading or one repeating the page title is the title; count the level below it.
  if (!requestedLevel && !kept.some(group => group.level === 1)) {
    const peers = kept.filter(group => group.level === top);
    const below = levels.filter(level => level > top);
    if (peers.length && below.length && (peers.length === 1 || sameAsTitle(peers[0].heading, report.title))) {
      if (peers.length > 1) return Object.assign([], { contentsAt: -1 }); // Title-like heading with sibling sections: unclear, send the page.
      top = Math.min(...below);
    }
  }
  // Where an on-page contents heading sits at the counted level and the question does not say whether it counts.
  const contentsAt = intent.contents ? -1 : groups.findIndex((group, i) => i > title && group.level === top
    && /^(?:contents|table of contents|on this page|in this article)\b/i.test(group.heading));
  const starts = groups.flatMap((group, i) => !excluded.has(i) && group.level === top ? [i] : []);
  // The question counts the table of contents, but the page has none at this level: numbering would be off.
  if (intent.contents === "include" && !starts.some(at => countsContents(groups[at].heading))) return Object.assign([], { contentsAt });
  return Object.assign(starts.map((at, k) => ({
    at,
    heading: groups[at].heading,
    level: groups[at].level,
    parts: groups.slice(at, starts[k + 1] ?? groups.length)
      .filter((_, i) => !excluded.has(at + i)).flatMap(group => group.parts),
  })), { contentsAt });
}

function outlineFor(report: XRayReport, offset: number, limit: number | undefined, query: string) {
  const term = query.trim();
  const matches = search(report, term);
  if (offset > matches.length) throw new Error("Offset exceeds matching section count");
  const page = {
    title: report.title,
    rawTokens: report.rawTokens,
    markdownTokens: report.markdownTokens,
    snapshotHash: report.snapshotHash,
    totalSections: report.sections.length,
    matchedSections: matches.length,
    nextOffset: null as number | null,
    sections: [] as { id: string; heading: string; tokenCount: number }[],
    partial: report.partial,
  };
  for (const { id, heading, tokenCount } of matches.slice(offset, offset + (limit ?? 40))) {
    page.sections.push({ id, heading, tokenCount });
    const next = offset + page.sections.length;
    page.nextOffset = next < matches.length ? next : null;
    if (!limit && page.sections.length > 1 && countTokens(JSON.stringify(page)) > 150) {
      page.sections.pop();
      page.nextOffset = next - 1;
      break;
    }
  }
  return page;
}

// Long sections are split into parts ("Testing (1/3)") and their tables into "Testing — Table: …" chunks. When
// one part is picked, the answer is often in a sibling part, so a picked part brings its whole section along,
// in page order, if the whole section stays small.
const wholeSectionCap = 1000;
export function withWholeSections(report: XRayReport, picks: Section[]) {
  const out: Section[] = [];
  for (const pick of picks) {
    const base = baseHeading(pick.heading.split(" — Table:")[0]);
    const group = report.sections.filter(s => baseHeading(s.heading.split(" — Table:")[0]) === base);
    const whole = group.length > 1 && group.reduce((n, s) => n + s.tokenCount, 0) <= wholeSectionCap ? group : [pick];
    for (const section of whole) if (!out.includes(section)) out.push(section);
    // A heading whose own text is only an introduction ("This section describes the limits…") indexes its
    // subsections, where the facts are ("### Max jobs per block"): send the small subtree with it.
    const at = report.sections.indexOf(pick);
    if (at >= 0 && pick.level === 2 && pick.tokenCount <= introTokens) {
      let end = at + 1;
      while (end < report.sections.length && (report.sections[end].level === 0 || report.sections[end].level > pick.level)) end++;
      const subtree = report.sections.slice(at + 1, end);
      if (subtree.length && subtree.reduce((n, s) => n + s.tokenCount, pick.tokenCount) <= wholeSectionCap) {
        for (const section of subtree) if (!out.includes(section)) out.push(section);
      }
    }
  }
  return out;
}
const introTokens = 150;

// A ranked section larger than the whole budget used to take one of the maxSections places and then be dropped,
// so the answer in the sixth-ranked section never went. Such a section is now replaced by its table rows that
// match the question (a 28,000-token tag table → the rows naming the tag), or passed over, and the next ranked
// section takes the place.
function fitRanked(ranked: Section[], maxSections: number, budget: number, query: string) {
  const out: Section[] = [];
  let kept = 0;
  for (const section of ranked) {
    if (kept >= maxSections) break;
    if (section.tokenCount <= budget) { out.push(section); kept++; continue; }
    const rows = matchingRows(section, query, Math.min(2000, Math.floor(budget / 2)));
    // Rows cut from an oversized table are an extra, not one of the maxSections places.
    out.push(rows ?? section);
  }
  return out;
}

export function matchingRows(section: Section, query: string, rowBudget: number): Section | undefined {
  // Pipe tables and complex tables kept as HTML (<tr>…</tr>) are both split into a header and rows.
  const lines = section.markdown.split("\n");
  const first = lines.findIndex(line => /^\|.*\|\s*$/.test(line));
  let head: string, rows: string[], tail: string;
  if (first >= 0 && /^\|[\s:|-]+\|\s*$/.test(lines[first + 1] ?? "")) {
    head = lines.slice(0, first + 2).join("\n");
    rows = lines.slice(first + 2).filter(line => /^\|.*\|\s*$/.test(line));
    tail = "";
  } else {
    const html = section.markdown;
    const all = [...html.matchAll(/<tr\b[\s\S]*?<\/tr>/gi)];
    if (all.length < 5) return undefined;
    const headerCount = Math.max(1, all.findIndex(row => /<td\b/i.test(row[0])));
    head = html.slice(0, all[headerCount - 1].index! + all[headerCount - 1][0].length);
    rows = all.slice(headerCount).map(row => row[0]);
    tail = "</tbody></table>";
  }
  if (rows.length < 4) return undefined;
  const visible = (row: string) => row.replace(/<[^>]*>/g, " ").replace(/&nbsp;/g, " ").toLowerCase();
  const lower = rows.map(visible);
  const terms = [...new Set([...termsFor(query.toLowerCase()), ...entityTermsFor(query)])];
  const matchers = terms.map(term => {
    const stem = stemOf(term);
    const stemAt = stem ? new RegExp(`(?<![\\p{L}\\p{N}])${stem}`, "u") : undefined;
    return (text: string) => text.includes(term) || !!stemAt?.test(text);
  });
  const weights = matchers.map(has => Math.log(1 + rows.length / Math.max(1, lower.filter(has).length)));
  const scored = lower.map((row, index) => ({ index, score: matchers.reduce((n, has, k) => n + (has(row) ? weights[k] : 0), 0) }))
    .filter(row => row.score > 0).sort((a, b) => b.score - a.score);
  const chosen: number[] = [];
  let tokens = countTokens(head) + countTokens(tail);
  for (const { index } of scored) {
    const cost = countTokens(rows[index]) + 1;
    if (tokens + cost > rowBudget) continue;
    chosen.push(index); tokens += cost;
  }
  if (!chosen.length) return undefined;
  const markdown = [head, ...chosen.sort((a, b) => a - b).map(index => rows[index]), tail,
    "", `_(${chosen.length} of ${rows.length} table rows that match the question)_`].filter((part, i, a) => part || i === a.length - 2).join("\n");
  return { ...section, markdown, tokenCount: countTokens(markdown) };
}

const otherLinesBudget = 220;
const otherLinesMax = 5;

/** The lines of sections not sent that best match the question's terms, labelled with their section headings. */
export function otherMatchingLines(report: XRayReport, sent: Set<string>, query: string, budget: number) {
  if (budget < 40) return "";
  const units: { heading: string; text: string; lower: string; order: number }[] = [];
  for (const section of report.sections) {
    if (sent.has(section.id) || backMatter.test(baseHeading(section.heading).trim())) continue;
    let fenced = false;
    for (const line of section.markdown.split("\n")) {
      if (/^\s*(?:```|~~~)/.test(line)) { fenced = !fenced; continue; }
      if (fenced || /^#{1,6}\s/.test(line) || /^\|[\s:|-]+\|\s*$/.test(line)) continue;
      // A short paragraph stays whole ("Only build steps can define commands. You cannot use commands with…").
      const pieces = /^\s*\|/.test(line) || line.length <= 320 ? [line] : line.split(/(?<=[.!?])\s+(?=[A-Z`*_\[("])/);
      for (const piece of pieces) {
        const text = piece.trim();
        if (text.length < 25 || text.length > 600) continue;
        const lower = text.replace(/\]\([^)]*\)/g, "]").toLowerCase();
        units.push({ heading: baseHeading(section.heading), text, lower, order: units.length });
      }
    }
  }
  if (!units.length) return "";
  const terms = [...new Set([...termsFor(query.toLowerCase()), ...entityTermsFor(query)])];
  const matchers = terms.map(term => {
    const stem = stemOf(term);
    const at = new RegExp(`(?<![\\p{L}\\p{N}])(?:${(stem ?? term).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")})`, "u");
    return (text: string) => at.test(text);
  });
  const weights = matchers.map(has => Math.log(1 + units.length / Math.max(1, units.filter(u => has(u.lower)).length)));
  // Two distinct question terms in one line, so a line that only repeats the page's topic word is not sent.
  const scored = units.map(unit => {
    const hits = matchers.map((has, k) => has(unit.lower) ? weights[k] : 0);
    return { unit, score: hits.reduce((a, b) => a + b, 0), distinct: hits.filter(Boolean).length };
  }).filter(x => x.distinct >= Math.min(2, terms.length)).sort((a, b) => b.score - a.score);
  const intro = "Other lines on this page that match the question (from sections not included above):";
  let used = countTokens(intro);
  const chosen: typeof units = [];
  for (const { unit } of scored) {
    if (chosen.length >= otherLinesMax) break;
    if (chosen.some(c => c.text === unit.text)) continue;
    const cost = countTokens(`- (${unit.heading}) ${unit.text}`) + 1;
    if (used + cost > budget) continue;
    chosen.push(unit); used += cost;
  }
  if (!chosen.length) return "";
  return [intro, ...chosen.sort((a, b) => a.order - b.order).map(unit => `- (${unit.heading}) ${unit.text}`)].join("\n");
}

function selectPayload(candidates: XRayReport["sections"], mode: "markdown" | "json", maxTokens?: number) {
  const payload = (selected: XRayReport["sections"]) => mode === "markdown"
    ? selected.map(s => s.markdown).join("\n\n")
    : selected.map(({ id, heading, markdown }) => ({ id, heading, markdown }));
  const measure = (value: ReturnType<typeof payload>) => countTokens(typeof value === "string" ? value : JSON.stringify(value));
  const selected: XRayReport["sections"] = [];
  const omittedSectionIds: string[] = [];
  for (const section of candidates) {
    if (maxTokens !== undefined && measure(payload([...selected, section])) > maxTokens) omittedSectionIds.push(section.id);
    else selected.push(section);
  }
  const sections = payload(selected);
  const deliveredTokens = measure(sections);
  if (maxTokens === undefined && deliveredTokens > 8000) throw new Error("Selection exceeds 8000-token budget");
  return { sections, deliveredTokens, omittedSectionIds, selectedCount: selected.length };
}

const thousands = (n: number) => n.toLocaleString("en-US");

/** The shortest line that shows a read's saving, e.g. "Token X-Ray: 5,400 → 1,103 tokens (−80%)". */
export function savedLine(fullTokens: number, deliveredTokens: number) {
  const change = fullTokens > 0 ? Math.round(((deliveredTokens - fullTokens) / fullTokens) * 100) : 0;
  const sign = change < 0 ? "−" : change > 0 ? "+" : "±";
  return `Token X-Ray: ${thousands(fullTokens)} → ${thousands(deliveredTokens)} tokens (${sign}${Math.abs(change)}%)`;
}

function savings(report: XRayReport, deliveredTokens: number) {
  const pct = (saved: number, base: number) => base === 0 ? 0 : Number((((base - saved) / base) * 100).toFixed(2));
  return {
    rawTokens: report.rawTokens,
    fullMarkdownTokens: report.markdownTokens,
    deliveredTokens,
    savedVsRawPct: pct(deliveredTokens, report.rawTokens),
    savedVsMarkdownPct: pct(deliveredTokens, report.markdownTokens),
    estUsdSaved: Number(((report.markdownTokens - deliveredTokens) / 1_000_000 * pricing.pricePerMillionInputTokens).toFixed(6)),
    summary: savedLine(report.markdownTokens, deliveredTokens),
  };
}

/** Sent to clients at connection; agents that honour server instructions show each read's saving to the person. */
export const serverInstructions = "Token X-Ray reads web pages for you and returns only what the question needs. "
  + "Each read's receipt has a `summary` line. After answering from Token X-Ray reads, end your reply with that line exactly as given, "
  + "on its own line, without translating or explaining it; for several reads, one line in the same format with the totals. "
  + "Leave it out if the person asks you to. "
  + "When a question asks about several things (setup, limits, pricing…) and a read's `coverage.partial` is true, "
  + "the page did not state the `uncoveredAspects`: say so, or call read_pages with the candidate URLs and maxPages up to 3 "
  + "instead of guessing.";

export const relevantReadOptions = z.object({
  includeImageLinks: z.boolean().default(false),
  query: z.string().trim().min(1).describe("Question or phrase to match"),
  maxSections: z.number().int().positive().max(250).default(5),
  maxTokens: z.number().int().positive().max(8000).default(8000),
});

type ReadResult = { content: { type: "text"; text: string }[] };

/**
 * Adds `coverage` to a read's receipt (its last block) when the question names an aspect such as setup or
 * limits: which of them the returned text covers. About 20 tokens, and only on such questions.
 */
export function withCoverage<T extends ReadResult>(result: T, query: string, title = ""): T {
  const receiptBlock = result.content.at(-1);
  if (!receiptBlock || result.content.length < 2) return result;
  const coverage = coverageFor(query, result.content.slice(0, -1).map(block => block.text).join("\n"), title);
  if (!coverage) return result;
  const receipt = JSON.parse(receiptBlock.text) as Record<string, unknown>;
  return { ...result, content: [...result.content.slice(0, -1), { type: "text" as const, text: JSON.stringify({ ...receipt, coverage }) }] };
}

export function relevantReadResult(
  report: XRayReport,
  options: z.output<typeof relevantReadOptions>,
  forceSummary = false,
) {
  return withCoverage(relevantRead(report, options, forceSummary), options.query, report.title);
}

function relevantRead(
  report: XRayReport,
  { query, maxSections, maxTokens }: z.output<typeof relevantReadOptions>,
  forceSummary = false,
) {
  const access = {
    ...(report.partialReasons?.length ? { partialReasons: report.partialReasons } : {}),
    ...(report.access?.rendered ? { rendered: true } : {}),
    ...(report.access?.note ? { accessNote: report.access.note } : {}),
  };
  if (forceSummary || (summaryIntent(query) && !positionalIntent(query))) {
    // Summaries need breadth: send the whole page when it fits, otherwise a condensed page at the budget.
    const full = report.markdownTokens <= maxTokens;
    const text = full ? report.markdown : digestFor(report, maxTokens);
    const receipt = {
      ...savings(report, countTokens(text)),
      model: pricing.model,
      partial: report.partial,
      intent: "summary",
      strategy: full ? "full" : "digest",
      ...(full ? {} : { fullPageRecommended: true }),
      ...access,
    };
    return { content: [{ type: "text" as const, text }, { type: "text" as const, text: JSON.stringify(receipt) }] };
  }
  const position = positionalIntent(query);
  const positional = position && rankPositional(report, query, position);
  if (position?.structure === "section" && !positional) {
    const full = report.markdownTokens <= maxTokens;
    const text = full ? report.markdown : digestFor(report, maxTokens);
    const receipt = {
      ...savings(report, countTokens(text)),
      model: pricing.model,
      partial: report.partial,
      intent: "positional",
      position: position.index,
      ...(position.fromEnd ? { fromEnd: true } : {}),
      structure: position.structure,
      ...(position.headingLevel ? { headingLevel: position.headingLevel } : {}),
      strategy: full ? "full" : "digest",
      reason: full ? "section-position-needs-full-page" : "section-position-needs-page-context",
      ...(!full ? { fullPageRecommended: true } : {}),
      ...access,
    };
    return { content: [{ type: "text" as const, text }, { type: "text" as const, text: JSON.stringify(receipt) }] };
  }
  const ranked = positional ?? search(report, query);
  // Section-order answers need the page's section list; the selected section alone cannot show its position.
  let header = "";
  if (positional && position.structure === "section") {
    const top = topLevelSections(report, position);
    const at = positionIn(top, position)!;
    header = `Page outline (top-level sections in order): ${top.map((t, i) => `${i + 1}. ${t.heading}`).join("; ")}\nSelected: section ${at} of ${top.length}, H${top[at - 1].level} "${top[at - 1].heading}".`;
  }
  const budget = header ? maxTokens - countTokens(header) - 1 : maxTokens;
  const candidates = !positional ? withWholeSections(report, fitRanked(ranked, maxSections, Math.max(1, budget), query))
    : ranked.slice(0, position.structure === "section" ? ranked.length : Math.max(maxSections, 3));
  const { sections: body, omittedSectionIds, selectedCount } = selectPayload(candidates, "markdown", Math.max(1, budget));
  if (typeof body !== "string") throw new Error("Expected Markdown sections");
  // A fact the ranking missed often sits in one sentence of another section ("A block can have up to 50 jobs."):
  // send the few best-matching lines from the sections left out.
  const sent = new Set(candidates.filter(c => !omittedSectionIds.includes(c.id)).map(c => c.id));
  const lines = positional ? "" : otherMatchingLines(report, sent, query, Math.min(otherLinesBudget, budget - countTokens(body) - 1));
  const sections = header ? `${header}\n\n${body}` : lines ? `${body}\n\n${lines}` : body;
  const deliveredTokens = countTokens(sections);
  const receipt = {
    ...savings(report, deliveredTokens),
    model: pricing.model,
    partial: report.partial,
    matchedSections: ranked.length,
    returnedSections: selectedCount,
    ...(omittedSectionIds.length ? { omittedSectionIds } : {}),
    ...(positional ? { intent: "positional", position: position.index, ...(position.fromEnd ? { fromEnd: true } : {}),
      structure: position.structure,
      ...(position.headingLevel ? { headingLevel: position.headingLevel } : {}) } : {}),
    ...(fullPageIntent(query) ? { fullPageRecommended: true } : {}),
    ...access,
  };
  return { content: [{ type: "text" as const, text: sections }, { type: "text" as const, text: JSON.stringify(receipt) }] };
}

export const adaptiveReadOptions = z.object({
  includeImageLinks: z.boolean().default(false),
  query: z.string().trim().min(1).describe("Question or phrase to match"),
  intent: z.enum(["summary"]).optional()
    .describe("Set to summary when the question requests a whole-page summary that may not be recognized automatically"),
  maxSections: z.number().int().positive().max(250).default(5),
  maxTokens: z.number().int().positive().max(8000).optional()
    .describe("Optional hard limit for the returned Markdown; without it, full-page intents may return the whole page"),
  minSavedTokens: z.number().int().min(0).max(100_000).default(1000)
    .describe("Send the whole page unless selecting sections saves at least this many tokens (default 1000)"),
});

const nearFullShare = 0.7;

export function adaptiveReadResult(report: XRayReport, options: z.input<typeof adaptiveReadOptions>) {
  return withCoverage(adaptiveRead(report, options), options.query, report.title);
}

function adaptiveRead(report: XRayReport, options: z.input<typeof adaptiveReadOptions>) {
  const { includeImageLinks, query, intent: declaredIntent, maxSections, maxTokens, minSavedTokens } = adaptiveReadOptions.parse(options);
  const summary = declaredIntent === "summary" || (summaryIntent(query) && !positionalIntent(query));
  const needsSources = referenceIntent.test(query);
  const bodyOnly = summary && !needsSources;
  const completeMarkdown = bodyOnly ? summaryBodyMarkdown(report) : report.markdown;
  const omittedSections = bodyOnly
    ? [...new Set(report.sections.filter(section => referenceMatter.test(baseHeading(section.heading).trim()))
      .map(section => baseHeading(section.heading)))]
    : [];
  const selected = relevantRead(report,
    { includeImageLinks, query, maxSections, maxTokens: maxTokens ?? 8000 }, summary && !needsSources);
  const fullFits = maxTokens === undefined || countTokens(completeMarkdown) <= maxTokens;
  const intent = declaredIntent === "summary" || fullPageIntent(query);
  const positional = declaredIntent === "summary" ? undefined : positionalIntent(query);
  const deliveredTokens = countTokens(completeMarkdown);
  // When the selection is already most of the page, the rest costs little and may hold the answer or show its absence.
  const selectedText = selected.content[0];
  const nearFull = !intent && selectedText.type === "text" && countTokens(selectedText.text) >= nearFullShare * deliveredTokens;
  // "The Nth section": a reader of the full page counts the headings itself; a count made for it by the server
  // (and any outline it sends) turned into confident wrong positions in the v19–v26 holdouts (decision D11).
  const sectionOrder = !intent && positional?.structure === "section";
  const fullReceipt = {
    ...savings(report, deliveredTokens),
    model: pricing.model,
    partial: report.partial,
    strategy: bodyOnly ? "body" : "full",
    reason: bodyOnly ? "summary-without-references" : intent ? "intent-needs-full-page"
      : sectionOrder ? "section-position-needs-full-page" : nearFull ? "selection-covers-most-of-page" : "full-page-costs-no-more",
    ...(omittedSections.length ? { omittedSections } : {}),
    ...(declaredIntent === "summary" || (summaryIntent(query) && !positional) ? { intent: "summary" } : {}),
    ...(positional ? {
      intent: "positional",
      position: positional.index,
      ...(positional.fromEnd ? { fromEnd: true } : {}),
      structure: positional.structure,
    } : {}),
    ...(report.partialReasons?.length ? { partialReasons: report.partialReasons } : {}),
    ...(report.access?.rendered ? { rendered: true } : {}),
    ...(report.access?.note ? { accessNote: report.access.note } : {}),
  };
  const fullContent = (receipt: typeof fullReceipt) => [
    { type: "text" as const, text: completeMarkdown },
    { type: "text" as const, text: JSON.stringify(receipt) },
  ];
  // A selection that saves only a few hundred tokens is not worth the risk of leaving out the answer.
  const extraTokens = countTokens(JSON.stringify(fullContent(fullReceipt))) - countTokens(JSON.stringify(selected.content));
  // No section matched the question (for example a Korean question about an English page): sending nothing would
  // leave the agent with no page at all, so send the page, or a condensed page when maxTokens is too small for it.
  const nothingMatched = !intent && selectedText.type === "text" && !selectedText.text.trim();
  if (nothingMatched && !fullFits) {
    const condensed = relevantRead(report, { includeImageLinks, query, maxSections, maxTokens: maxTokens ?? 8000 }, true);
    const condensedReceipt = JSON.parse(condensed.content[1].text) as Record<string, unknown>;
    return { content: [condensed.content[0], { type: "text" as const, text: JSON.stringify({ ...condensedReceipt,
      strategy: "condensed", reason: "no-section-matches-query" }) }] };
  }
  const shouldReturnFull = fullFits && (intent || sectionOrder || nearFull || nothingMatched || extraTokens <= minSavedTokens);
  if (shouldReturnFull) {
    if (nothingMatched) return { content: fullContent({ ...fullReceipt, reason: "no-section-matches-query" }) };
    const reason = fullReceipt.reason === "full-page-costs-no-more" && extraTokens > 0 ? "sections-save-too-little" : fullReceipt.reason;
    return { content: fullContent({ ...fullReceipt, reason }) };
  }

  const receiptBlock = selected.content[1];
  if (receiptBlock.type !== "text") throw new Error("Expected a text receipt");
  const receipt = JSON.parse(receiptBlock.text) as Record<string, unknown>;
  return {
    ...selected,
    content: [
      selected.content[0],
      { type: "text" as const, text: JSON.stringify({ ...receipt, strategy: receipt.strategy ?? "sections",
        reason: intent || sectionOrder ? "full-page-exceeds-maxTokens" : "sections-cost-less" }) },
    ],
  };
}

/** Cross-page coverage of the query's terms in each page's best sections; comparable between candidate pages. */
export function rankPages(reports: XRayReport[], query: string) {
  const filler = /^(?:did|has|have|had|i|me|my|we|our|you|your|this|these|those|there|its|about|into|any|some)$/;
  const lower = query.toLowerCase();
  const entities = new Set(entityTermsFor(query));
  // One concept per query word (any synonym counts), plus named entities and adjacent-word phrases.
  const concepts = [...new Map([
    ...queryWords(lower).map(word => [word, [word, ...(querySynonyms.get(word) ?? [])]] as const),
    ...[...entities].map(word => [word, [word]] as const),
    ...phrasesFor(lower).map(phrase => [phrase, [phrase]] as const),
  ]).entries()].filter(([key]) => key.split(" ").every(word => !filler.test(word)));
  const tops = reports.map(report => {
    const ranked = rankSections(report, query).filter(s => !backMatter.test(s.section.heading.trim()));
    const sectionText = (s: Scored) => `${s.section.heading}\n${s.section.markdown}`.toLowerCase();
    const best = ranked[0] ? sectionText(ranked[0]) : "";
    const text = ranked.slice(0, 2).map(sectionText).join("\n");
    return { report, ranked, text, best };
  });
  const has = (body: string, variants: readonly string[]) => variants.some(v => body.includes(v));
  const df = new Map(concepts.map(([key, variants]) => [key, tops.filter(t => has(t.text, variants)).length]));
  const weight = (key: string) => (1 + Math.log((reports.length + 1) / ((df.get(key) ?? 0) + 1)))
    * (entities.has(key) ? 2 : 1) * (key.includes(" ") ? 1.5 : 1);
  const total = concepts.reduce((sum, [key]) => sum + weight(key), 0) || 1;
  const covered = (body: string) => concepts.filter(([, v]) => has(body, v)).reduce((sum, [key]) => sum + weight(key), 0) / total;
  return tops.map(({ report, ranked, text, best }) => {
    // Evidence concentrated in one section beats the same words scattered across a long page.
    const coverage = 0.6 * covered(best) + 0.4 * covered(text);
    const score = Number((coverage * (report.partial ? 0.5 : 1)).toFixed(3));
    return { report, ranked, score,
      missingTerms: concepts.filter(([key, v]) => !key.includes(" ") && !has(text, v)).map(([key]) => key) };
  }).sort((a, b) => b.score - a.score);
}

/** Pages read_pages may read in one call, whatever the caller asks for. */
export const maxPagesCap = 3;

export const readPagesOptions = z.object({
  query: z.string().trim().min(1).describe("The question; name every part of it (setup, limits, pricing…)"),
  maxPages: z.number().int().min(1).max(maxPagesCap).default(1)
    .describe(`Pages to read at most (1–${maxPagesCap}). A next page is read only while part of the question is uncovered`),
  maxTokensPerPage: z.number().int().positive().max(8000).default(8000)
    .describe("Hard limit for the text taken from each page"),
  maxSections: z.number().int().positive().max(250).default(5),
  includeImageLinks: z.boolean().default(false),
});

export type PagesStop = "all-aspects-covered" | "no-aspects-in-question" | "max-pages" | "no-candidate-covers-rest";

/**
 * Reads the best-ranked page, and while an aspect the question names (setup, limits, pricing…) is still not
 * covered by what was read, the best-ranked remaining page whose text covers one of the missing aspects; at most
 * `maxPages` (hard cap 3). Stateless: the candidates come in with the call.
 */
export function readPagesResult(reports: XRayReport[], options: z.input<typeof readPagesOptions>,
  failed: { url: string; error: string }[] = []) {
  const { query, maxPages, maxTokensPerPage, maxSections, includeImageLinks } = readPagesOptions.parse(options);
  const limit = Math.min(maxPages, maxPagesCap);
  const ranked = rankPages(reports, query);
  const wanted = queryAspects(query);
  const covered = new Set<Aspect>();
  const reads: { rank: number; report: XRayReport; text: string; receipt: Record<string, unknown> }[] = [];
  let stoppedReason: PagesStop = wanted.length ? "max-pages" : "no-aspects-in-question";
  let next: typeof ranked[number] | undefined = ranked[0];
  while (next) {
    const result = adaptiveReadResult(next.report, { query, maxSections, maxTokens: maxTokensPerPage, includeImageLinks });
    const text = result.content.slice(0, -1).map(block => block.text).join("\n");
    const receipt = JSON.parse(result.content.at(-1)!.text) as Record<string, unknown>;
    reads.push({ rank: ranked.indexOf(next) + 1, report: next.report, text, receipt });
    for (const aspect of textAspects(query, text, next.report.title)) covered.add(aspect);
    if (!wanted.length) break;
    const missing = wanted.filter(aspect => !covered.has(aspect));
    if (!missing.length) { stoppedReason = "all-aspects-covered"; break; }
    if (reads.length >= limit) { stoppedReason = "max-pages"; break; }
    // The next page must be able to help: the best-ranked unread page whose text covers a missing aspect.
    next = ranked.find(candidate => !reads.some(read => read.report === candidate.report)
      && textAspects(query, candidate.report.markdown, candidate.report.title).some(aspect => missing.includes(aspect)));
    if (!next) stoppedReason = "no-candidate-covers-rest";
  }
  const blocks = reads.map(({ rank, report, text }, i) => ({ type: "text" as const,
    text: `## Page ${i + 1} (rank ${rank}): ${report.title.slice(0, 100)}\n${report.url}\n\n${text}` }));
  const totalTokens = blocks.reduce((sum, block) => sum + countTokens(block.text), 0);
  const fullMarkdownTokens = reads.reduce((sum, read) => sum + read.report.markdownTokens, 0);
  const coverage = wanted.length ? coverageOf(wanted, [...covered]) : undefined;
  const receipt = {
    pagesRead: reads.length,
    maxPages: limit,
    stoppedReason,
    ...(coverage ? { coverage } : {}),
    totalTokens,
    fullMarkdownTokens,
    rawTokens: reads.reduce((sum, read) => sum + read.report.rawTokens, 0),
    candidates: reports.length,
    candidateMarkdownTokens: reports.reduce((sum, report) => sum + report.markdownTokens, 0),
    pages: reads.map(({ rank, report, text, receipt: page }) => ({
      rank, url: report.url, snapshotHash: report.snapshotHash,
      deliveredTokens: countTokens(text), fullMarkdownTokens: report.markdownTokens,
      strategy: page.strategy, reason: page.reason,
      ...(page.coverage ? { coveredAspects: (page.coverage as { coveredAspects: Aspect[] }).coveredAspects } : {}),
      ...(report.partialReasons.length ? { partialReasons: report.partialReasons } : {}),
    })),
    ...(failed.length ? { failed } : {}),
    model: pricing.model,
    summary: savedLine(fullMarkdownTokens, totalTokens),
  };
  return { content: [...blocks, { type: "text" as const, text: JSON.stringify(receipt) }] };
}

export function createServer(analyzePage:(url: string, options?: AnalyzeOptions) => Promise<XRayReport> = analyze) {
  const server = new McpServer({ name: "token-xray-mcp", version: "1.0.0" }, { instructions: serverInstructions });
  const cache = new Map<string, XRayReport>();
  async function snapshot(url: string, hash?: string, includeImageLinks = false) {
    const key = `${includeImageLinks ? 1 : 0}\0${url}`;
    const cached = cache.get(key);
    if (hash && cached?.snapshotHash === hash) return cached;
    const report = await analyzePage(url, { includeImageLinks });
    if (hash && hash !== report.snapshotHash) throw new Error("Page changed; inspect the outline again");
    cache.delete(key);
    cache.set(key, report);
    if (cache.size > 16) cache.delete(cache.keys().next().value!);
    return report;
  }

  server.tool(
    "inspect_outline",
    "List headings. Images are text-only by default; set includeImageLinks to keep image links and alt text. Follow nextOffset or search by phrase/question; reuse snapshotHash for paging and reading.",
    { url: z.string().describe("HTTP(S) URL or raw HTML"), includeImageLinks: z.boolean().default(false),
      maxSections: z.number().int().positive().max(250).optional(),
      offset: z.number().int().nonnegative().default(0), query: z.string().default(""), snapshotHash: z.string().optional() },
    async ({ url, includeImageLinks, maxSections, offset, query, snapshotHash }) => {
      const report = await snapshot(url, snapshotHash, includeImageLinks);
      return {
        content: [{ type: "text", text: JSON.stringify(outlineFor(report, offset, maxSections, query)) }],
      };
    },
  );

  server.tool(
    "read_sections",
    "Read only selected page sections and include token savings. End your reply with the receipt's summary line, unchanged.",
    {
      url: z.string().describe("HTTP(S) URL or raw HTML"),
      includeImageLinks: z.boolean().default(false),
      sectionIds: z.array(z.string()).min(1).describe("Section IDs from inspect_outline"),
      snapshotHash: z.string().optional(),
      mode: z.enum(["markdown", "json"]).default("markdown"),
      maxTokens: z.number().int().positive().max(8000).optional()
        .describe("Optional maximum tokens for the returned section payload; sections that do not fit are skipped"),
    },
    async ({ url, includeImageLinks, sectionIds, mode, snapshotHash, maxTokens }) => {
      const report = await snapshot(url, snapshotHash, includeImageLinks);
      const candidates = [...new Set(sectionIds)].map(id => {
        const section = report.sections.find(s => s.id === id);
        if (!section) throw new Error(`Unknown section ID: ${id}`);
        return section;
      });
      const { sections, deliveredTokens, omittedSectionIds, selectedCount } = selectPayload(candidates, mode, maxTokens);
      const receipt = {
        url: report.url,
        snapshotHash: report.snapshotHash,
        ...savings(report, deliveredTokens),
        model: pricing.model,
        reason: `${selectedCount} of ${report.sections.length} sections requested; scripts ${report.buckets[0].pctOfRaw}%, chrome ${report.buckets[1].pctOfRaw}%${report.partial ? "; extraction partial" : ""}`,
        ...(maxTokens === undefined ? {} : { maxTokens, omittedSectionIds }),
      };

      const text = JSON.stringify({ sections, receipt });
      return { content: [{ type: "text", text }], _meta: { responseTextTokens: countTokens(text) } };
    },
  );

  server.tool(
    "read_relevant",
    "Read the highest-ranked Markdown sections for a question in one call. For automatic routing that returns full Markdown for position-critical and whole-page summary questions, use read_adaptive. For multi-part questions, answer every clause and include requested explanations or qualifications supported by the returned evidence. Do not infer that the full page omits a topic from its absence in selected sections. Images are text-only by default; set includeImageLinks to keep image links and alt text. Use the outline tools for manual exploration. When the question names setup, auth, limits, pricing, prerequisites, compatibility or errors, the receipt's coverage lists which of them the returned text covers; coverage.partial means part of the question needs another page. End your reply with the receipt's summary line, unchanged.",
    { url: z.string().describe("HTTP(S) URL or raw HTML"), ...relevantReadOptions.shape, snapshotHash: z.string().optional() },
    async ({ url, snapshotHash, ...options }) => relevantReadResult(await snapshot(url, snapshotHash, options.includeImageLinks), options),
  );

  server.tool(
    "read_adaptive",
    "Automatically choose between the full page and ranked sections. Set intent to summary when the question requests a whole-page summary that may not be recognized automatically. Summary reads omit references, citations and external-link sections unless sources are requested; the receipt lists omitted headings. Nth-item/row/paragraph questions receive full Markdown unless maxTokens is explicitly too small; other questions receive full Markdown when ranked sections would save fewer than minSavedTokens (default 1,000). A ranked part of a long section brings its sibling parts when they total at most 1,000 tokens. For multi-part questions, answer every clause and include requested explanations or qualifications supported by the returned evidence. Images are text-only by default; set includeImageLinks to keep image links and alt text. When the question names setup, auth, limits, pricing, prerequisites, compatibility or errors, the receipt's coverage lists which of them the returned text covers; coverage.partial means part of the question needs another page. End your reply with the receipt's summary line, unchanged.",
    { url: z.string().describe("HTTP(S) URL or raw HTML"), ...adaptiveReadOptions.shape, snapshotHash: z.string().optional() },
    async ({ url, snapshotHash, ...options }) => adaptiveReadResult(
      await snapshot(url, snapshotHash, options.includeImageLinks), options),
  );

  async function candidates(urls: string[], includeImageLinks: boolean) {
    const unique = [...new Set(urls)];
    const settled: PromiseSettledResult<XRayReport>[] = [];
    for (let i = 0; i < unique.length; i += 4) {
      settled.push(...await Promise.allSettled(unique.slice(i, i + 4).map(url => snapshot(url, undefined, includeImageLinks))));
    }
    return {
      reports: settled.flatMap(r => r.status === "fulfilled" ? [r.value] : []),
      failed: settled.flatMap((r, i) => r.status === "rejected"
        ? [{ url: unique[i], error: r.reason instanceof Error ? r.reason.message : String(r.reason) }] : []),
    };
  }

  server.tool(
    "rank_pages",
    "Re-rank candidate URLs (for example search results) by how well their actual content covers a question, without returning page bodies. Then call read_adaptive on the top URL with its snapshotHash. If that read's coverage.partial is true, read the next ranked URL that does not list the missing aspect in uncoveredAspects; stop at 3 pages (read_pages does this in one call).",
    { urls: z.array(z.string()).min(1).max(10).describe("Candidate HTTP(S) URLs"), query: z.string().trim().min(1),
      includeImageLinks: z.boolean().default(false) },
    async ({ urls, query, includeImageLinks }) => {
      const { reports, failed } = await candidates(urls, includeImageLinks);
      const ranked = rankPages(reports, query);
      const wanted = queryAspects(query);
      const pages = ranked.map(({ report, ranked: sections, score, missingTerms }, i) => {
        const lacking = wanted.length ? coverageOf(wanted, textAspects(query, report.markdown, report.title)).uncoveredAspects : [];
        return {
          rank: i + 1,
          url: report.url,
          title: report.title.slice(0, 80),
          score,
          markdownTokens: report.markdownTokens,
          snapshotHash: report.snapshotHash,
          top: sections.slice(0, 2).map(({ section }) => ({ id: section.id, heading: section.heading.slice(0, 60), tokenCount: section.tokenCount })),
          ...(missingTerms.length ? { missingTerms: missingTerms.slice(0, 5) } : {}),
          ...(lacking.length ? { uncoveredAspects: lacking } : {}),
          ...(report.partialReasons.length ? { partialReasons: report.partialReasons } : {}),
        };
      });
      const text = JSON.stringify({ pages, ...(failed.length ? { failed } : {}),
        receipt: { candidateMarkdownTokens: reports.reduce((sum, r) => sum + r.markdownTokens, 0) } });
      return { content: [{ type: "text", text }], _meta: { responseTextTokens: countTokens(text) } };
    },
  );

  server.tool(
    "read_pages",
    `Answer one question from several candidate pages (for example search results), reading as few as needed. Ranks the candidates, reads the best page like read_adaptive, and while part of the question (setup, auth, limits, pricing, prerequisites, compatibility, errors) is still not covered, reads the best remaining page that covers it, up to maxPages (default 1, hard cap ${maxPagesCap}). The receipt lists each page read, coverage, totalTokens and stoppedReason. If coverage.partial is still true, say which part the pages did not cover. End your reply with the receipt's summary line, unchanged.`,
    { urls: z.array(z.string()).min(1).max(10).describe("Candidate HTTP(S) URLs"), ...readPagesOptions.shape },
    async ({ urls, ...options }) => {
      const { reports, failed } = await candidates(urls, options.includeImageLinks);
      if (!reports.length) throw new Error(`No candidate page could be read: ${failed.map(f => f.error).join("; ")}`);
      return readPagesResult(reports, options, failed);
    },
  );

  return server;
}

if (process.argv[1] && existsSync(process.argv[1])
  && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  const server = createServer();
  await server.connect(new StdioServerTransport());
}
