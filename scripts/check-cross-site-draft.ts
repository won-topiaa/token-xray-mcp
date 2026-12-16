import { JSDOM } from "jsdom";
import { fetchHtml } from "../src/core/analyzer.js";
import { crossSiteDraft } from "./cross-site-draft.js";
import { normalizeVisible, sha256 } from "./evidence-block.js";

async function main() {
  const pages = new Map<string, { html: string; hash: string }>();
  const failures: string[] = [];
  for (const [index, [url, question, selector, cue]] of crossSiteDraft.entries()) {
    try {
      if (!pages.has(url)) {
        const page = await fetchHtml(url);
        if (page.partial) throw new Error("Partial source");
        pages.set(url, { html: page.html, hash: sha256(page.html) });
      }
      const dom = new JSDOM(pages.get(url)!.html);
      try {
        const normalizedCue = normalizeVisible(cue).toLowerCase();
        const matches = [...dom.window.document.querySelectorAll(selector)]
          .filter(node => normalizeVisible(node.textContent ?? "").toLowerCase().includes(normalizedCue));
        if (matches.length !== 1) throw new Error(`${matches.length} candidates`);
        console.log(JSON.stringify({ index, url, question, sourceHash: pages.get(url)!.hash,
          blockHash: sha256(normalizeVisible(matches[0].textContent ?? "")) }));
      } finally { dom.window.close(); }
    } catch (error) {
      failures.push(`${index}: ${String(error)}`);
    }
  }
  if (failures.length) {
    console.error(failures.join("\n"));
    process.exitCode = 1;
  }
  console.error(`Draft only: ${crossSiteDraft.length - failures.length}/${crossSiteDraft.length} unique candidate blocks; not scored or frozen.`);
}

main().catch(error => { console.error(error); process.exitCode = 1; });
