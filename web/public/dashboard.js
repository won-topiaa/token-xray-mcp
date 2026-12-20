import { fmt, setupSwitch, t } from "/i18n.js";
import { setupGuide } from "/ui.js";
import "/ref.js";

const $ = id => document.getElementById(id);
const compact = n => n >= 1e6 ? `${(n / 1e6).toFixed(2)}M` : n >= 1e4 ? `${(n / 1e3).toFixed(1)}k` : fmt(n);
const el = (tag, props = {}, ...children) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
};

let data;
let failure;

function render() {
  if (failure) {
    $("status").textContent = t("dash.loadFailed", { status: failure });
    $("status").classList.add("error");
    return;
  }
  if (!data) return;
  const { days, total: tt, pricing } = data;
  const price = pricing.pricePerMillionInputTokens;
  const pct = tt.baselineMarkdownTokens ? Math.round(tt.savedTokens / tt.baselineMarkdownTokens * 1000) / 10 : 0;
  $("t-saved").textContent = compact(Math.max(0, tt.savedTokens));
  $("t-saved-pct").textContent = tt.baselineMarkdownTokens ? t("dash.savedPct", { pct }) : t("dash.noReads");
  $("t-reads").textContent = fmt(tt.readCalls);
  $("t-calls").textContent = t("dash.calls", { n: fmt(tt.toolCalls) });
  $("t-delivered").textContent = compact(tt.deliveredTokens);
  $("t-baseline").textContent = t("dash.ofFull", { n: compact(tt.baselineMarkdownTokens) });
  $("t-usd").textContent = `$${(Math.max(0, tt.savedTokens) / 1e6 * price).toFixed(2)}`;
  $("t-price").textContent = t("dash.price", { price });
  $("raw-note").textContent = tt.baselineRawTokens
    ? t("dash.rawNote", { pct: Math.round((1 - tt.deliveredTokens / tt.baselineRawTokens) * 1000) / 10, n: compact(tt.baselineRawTokens) })
    : t("dash.noReads");
  $("web-count").textContent = fmt(tt.webAnalyses);

  // Start at the first day with use (at most 30 days back, at least the last 7).
  const first = days.findIndex(d => d.toolCalls > 0);
  const shown = days.slice(Math.min(first < 0 ? days.length : first, days.length - 7));
  const max = Math.max(1, ...shown.map(d => Math.max(d.baselineMarkdownTokens, d.deliveredTokens)));
  $("days").replaceChildren(...shown.map(d => el("div", {
    className: "day",
    title: t("dash.dayTitle", { day: d.day, reads: fmt(d.readCalls), sent: fmt(d.deliveredTokens), full: fmt(d.baselineMarkdownTokens) }),
  },
  el("span", { className: "day-label", textContent: d.day.slice(5) }),
  el("span", { className: "day-bars" },
    el("span", { className: "day-full", style: `width:${d.baselineMarkdownTokens / max * 100}%` }),
    el("span", { className: "day-sent", style: `width:${d.deliveredTokens / max * 100}%` })),
  el("span", { className: "day-num", textContent: d.readCalls ? t("dash.dayReads", { n: fmt(d.readCalls) }) : "" }))));
  const sources = Object.entries(tt.bySource ?? {})
    .filter(([, c]) => c.visits || c.readCalls)
    .sort((a, b) => b[1].readCalls - a[1].readCalls || b[1].visits - a[1].visits);
  const sum = key => sources.reduce((n, [, c]) => n + (c[key] ?? 0), 0);
  // Reads through the plain address (no ?ref=) make up the rest, so the rows add up to the totals above.
  // Visits are only counted for links that name a channel, so that cell stays empty.
  const direct = {
    readCalls: Math.max(0, tt.readCalls - sum("readCalls")),
    saved: (tt.baselineMarkdownTokens - sum("baselineMarkdownTokens")) - (tt.deliveredTokens - sum("deliveredTokens")),
  };
  const row = (name, visits, reads, saved, className = "") => el("tr", { className },
    el("td", { textContent: name }), el("td", { textContent: visits }), el("td", { textContent: reads }),
    el("td", { textContent: fmt(Math.max(0, saved)) }));
  const rows = sources.map(([name, c]) =>
    row(name, fmt(c.visits), fmt(c.readCalls), c.baselineMarkdownTokens - c.deliveredTokens));
  if (direct.readCalls) rows.push(row(t("dash.srcDirect"), "–", fmt(direct.readCalls), direct.saved, "direct"));
  $("source-rows").replaceChildren(...rows);
  $("sources").hidden = !rows.length;
  $("tiles").hidden = false;
  $("daily").hidden = false;
  $("status").textContent = "";
}

const guide = setupGuide("dashboard", [
  { key: "guide.dash.1", target: "#tiles" },
  { key: "guide.dash.2", target: "#daily" },
]);
setupSwitch("dash.title", () => {
  render();
  guide.redraw();
});
try {
  const response = await fetch("/api/usage");
  if (!response.ok) failure = response.status;
  else data = await response.json();
} catch {
  failure = "network";
}
render();
