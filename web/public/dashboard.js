const $ = id => document.getElementById(id);
const fmt = n => n.toLocaleString("en-US");
const compact = n => n >= 1e6 ? `${(n / 1e6).toFixed(2)}M` : n >= 1e4 ? `${(n / 1e3).toFixed(1)}k` : fmt(n);
const el = (tag, props = {}, ...children) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
};

try {
  const response = await fetch("/api/usage");
  if (!response.ok) throw new Error(`Could not load usage (${response.status})`);
  const { days, total: t, pricing } = await response.json();
  const pricePerMillion = pricing.pricePerMillionInputTokens;

  const pct = t.baselineMarkdownTokens ? Math.round(t.savedTokens / t.baselineMarkdownTokens * 1000) / 10 : 0;
  $("t-saved").textContent = compact(Math.max(0, t.savedTokens));
  $("t-saved-pct").textContent = t.baselineMarkdownTokens ? `${pct}% less than full pages` : "no reads yet";
  $("t-reads").textContent = fmt(t.readCalls);
  $("t-calls").textContent = `${fmt(t.toolCalls)} tool calls in all`;
  $("t-delivered").textContent = compact(t.deliveredTokens);
  $("t-baseline").textContent = `of ${compact(t.baselineMarkdownTokens)} tokens in full`;
  $("t-usd").textContent = `$${(Math.max(0, t.savedTokens) / 1e6 * pricePerMillion).toFixed(2)}`;
  $("t-price").textContent = `at $${pricePerMillion} per million input tokens`;
  $("raw-note").textContent = t.baselineRawTokens
    ? `${Math.round((1 - t.deliveredTokens / t.baselineRawTokens) * 1000) / 10}% less than the ${compact(t.baselineRawTokens)} tokens of raw HTML`
    : "no reads yet";
  $("web-count").textContent = fmt(t.webAnalyses);

  // Start at the first day with use (at most 30 days back, at least the last 7).
  const first = days.findIndex(d => d.toolCalls > 0);
  const shown = days.slice(Math.min(first < 0 ? days.length : first, days.length - 7));
  const max = Math.max(1, ...shown.map(d => Math.max(d.baselineMarkdownTokens, d.deliveredTokens)));
  $("days").replaceChildren(...shown.map(d => {
    const row = el("div", { className: "day", title: `${d.day}: ${fmt(d.readCalls)} reads, ${fmt(d.deliveredTokens)} of ${fmt(d.baselineMarkdownTokens)} tokens` },
      el("span", { className: "day-label", textContent: d.day.slice(5) }),
      el("span", { className: "day-bars" },
        el("span", { className: "day-full", style: `width:${d.baselineMarkdownTokens / max * 100}%` }),
        el("span", { className: "day-sent", style: `width:${d.deliveredTokens / max * 100}%` })),
      el("span", { className: "day-num", textContent: d.readCalls ? `${fmt(d.readCalls)} reads` : "" }));
    return row;
  }));
  $("tiles").hidden = false;
  $("daily").hidden = false;
  $("status").textContent = "";
} catch (error) {
  $("status").textContent = error.message;
  $("status").classList.add("error");
}
