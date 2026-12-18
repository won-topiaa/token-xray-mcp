import { t } from "/i18n.js";

/** Copy buttons: <button data-copy="id-of-element">. */
export function setupCopy() {
  document.querySelectorAll("[data-copy]").forEach(button => button.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(document.getElementById(button.dataset.copy).textContent);
      button.textContent = t("copied");
    } catch {
      button.textContent = t("copyManual");
    }
    setTimeout(() => { button.textContent = t("copy"); }, 1600);
  }));
}

const seenKey = page => `guide:${page}`;
const hasSeen = page => { try { return localStorage.getItem(seenKey(page)) === "done"; } catch { return true; } };
const markSeen = page => { try { localStorage.setItem(seenKey(page), "done"); } catch { /* private mode */ } };

/**
 * A short step-by-step guide in a card at the corner of the screen. It opens by itself on a
 * person's first visit to the page, and again from any [data-guide] button. Each step can point
 * at part of the page: that part is scrolled into view and outlined.
 * steps: [{ key: "guide.home.1", target?: "#selector" }], text from `${key}.t` and `${key}.b`.
 */
export function setupGuide(page, steps) {
  const box = document.createElement("aside");
  box.className = "guide";
  box.hidden = true;
  box.setAttribute("role", "dialog");
  box.setAttribute("aria-labelledby", "guide-title");
  box.innerHTML = `
    <div class="guide-top"><span id="guide-step"></span><button type="button" class="guide-close"></button></div>
    <h2 id="guide-title"></h2>
    <p id="guide-body"></p>
    <div class="guide-foot"><div class="guide-dots" aria-hidden="true"></div>
      <div class="guide-buttons"><button type="button" class="secondary" id="guide-back"></button><button type="button" id="guide-next"></button></div></div>`;
  document.body.append(box);
  const $ = selector => box.querySelector(selector);
  let index = 0;
  let lit;

  const visibleTarget = step => {
    const node = step.target && document.querySelector(step.target);
    return node && node.offsetParent !== null ? node : undefined;
  };

  function light(node) {
    lit?.classList.remove("spotlight");
    lit = node;
    if (!node) return;
    node.classList.add("spotlight");
    const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
    node.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "center" });
  }

  function draw(moved = false) {
    const step = steps[index];
    $("#guide-step").textContent = t("guide.step", { n: index + 1, total: steps.length });
    $("#guide-title").textContent = t(`${step.key}.t`);
    $("#guide-body").textContent = t(`${step.key}.b`);
    $(".guide-close").textContent = "×";
    $(".guide-close").setAttribute("aria-label", t("guide.close"));
    $("#guide-back").textContent = t("guide.back");
    $("#guide-back").hidden = index === 0;
    $("#guide-next").textContent = index === steps.length - 1 ? t("guide.done") : t("guide.next");
    $(".guide-dots").replaceChildren(...steps.map((_, i) => Object.assign(document.createElement("i"), { className: i === index ? "on" : "" })));
    if (moved) light(visibleTarget(step));
  }

  // Focus moves into the guide only when someone opened it; the first-visit one leaves focus alone.
  function open(byPerson = false) {
    index = 0;
    box.hidden = false;
    draw(true);
    if (byPerson) $("#guide-next").focus({ preventScroll: true });
  }

  function close() {
    box.hidden = true;
    light(undefined);
    markSeen(page);
  }

  $(".guide-close").addEventListener("click", close);
  $("#guide-back").addEventListener("click", () => { index = Math.max(0, index - 1); draw(true); });
  $("#guide-next").addEventListener("click", () => {
    if (index === steps.length - 1) return close();
    index += 1;
    draw(true);
  });
  box.addEventListener("keydown", event => { if (event.key === "Escape") close(); });
  document.querySelectorAll("[data-guide]").forEach(button => button.addEventListener("click", () => open(true)));
  if (!hasSeen(page)) setTimeout(() => { if (box.hidden) open(false); }, 700);

  return { redraw: () => { if (!box.hidden) draw(); } };
}
