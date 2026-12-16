import { createHash } from "node:crypto";
import { JSDOM } from "jsdom";
import { marked } from "marked";

export const sha256 = (text: string) => createHash("sha256").update(text).digest("hex");

export function normalizeTerms(text: string): string {
  return text.normalize("NFC").toLowerCase().replace(/[\p{P}\p{S}]+/gu, " ").replace(/\s+/g, " ").trim();
}

export function normalizeVisible(text: string): string {
  return text.normalize("NFC").replace(/\s+/g, " ").trim();
}

export function renderedVisible(markdown: string): string {
  return normalizeVisible(JSDOM.fragment(marked.parse(markdown, { async: false })).textContent ?? "");
}

export function sourceAnswerBlock(
  html: string,
  cue: string,
  criteria: readonly (readonly string[])[],
): { text: string | null; hash: string | null; length: number | null; candidateCount: number } {
  const dom = new JSDOM(html);
  try {
    const candidates = [...dom.window.document.querySelectorAll("p, dd, li, dt")]
      .map(node => normalizeVisible(node.textContent ?? ""))
      .filter(text => {
        const normalized = normalizeTerms(text);
        return normalized.includes(normalizeTerms(cue))
          && criteria.every(group => group.some(term => normalized.includes(normalizeTerms(term))));
      });
    const unique = [...new Set(candidates)].sort((a, b) => a.length - b.length || a.localeCompare(b));
    const text = unique[0] ?? null;
    return { text, hash: text === null ? null : sha256(text), length: text?.length ?? null,
      candidateCount: unique.length };
  } finally { dom.window.close(); }
}

export function explicitSourceBlock(
  html: string,
  selector: string,
  cue: string,
): { text: string | null; hash: string | null; candidateCount: number } {
  const dom = new JSDOM(html);
  try {
    const matches = [...dom.window.document.querySelectorAll(selector)]
      .filter(node => normalizeTerms(node.textContent ?? "").includes(normalizeTerms(cue)));
    const leaves = matches.filter(node => ![...node.querySelectorAll(selector)]
      .some(child => normalizeTerms(child.textContent ?? "").includes(normalizeTerms(cue))));
    const text = leaves.length === 1 ? normalizeVisible(leaves[0].textContent ?? "") : null;
    return { text, hash: text === null ? null : sha256(text), candidateCount: leaves.length };
  } finally { dom.window.close(); }
}
