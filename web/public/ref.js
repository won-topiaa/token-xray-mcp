// A shared link can name the channel it was posted in, such as /connect?ref=n8n. The page then counts
// one visit for that channel and keeps the name on links within the site, so the connect page can put
// it in the MCP address and later reads count for the same channel. Only per-channel totals are kept
// on the server, and nothing is stored in the browser.
const raw = new URLSearchParams(location.search).get("ref") ?? "";
export const ref = /^[a-z0-9-]{1,24}$/i.test(raw) ? raw.toLowerCase() : "";

if (ref) {
  const nav = performance.getEntriesByType("navigation")[0];
  const arrived = !document.referrer.startsWith(location.origin) && nav?.type !== "reload" && nav?.type !== "back_forward";
  if (arrived) {
    fetch("/api/visit", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ref }), keepalive: true })
      .catch(() => { /* counting is best effort */ });
  }
  // Links are rewritten when clicked, so text swapped in by the language switch is covered too.
  document.addEventListener("click", event => {
    const link = event.target instanceof Element ? event.target.closest('a[href^="/"]') : null;
    if (!link) return;
    const url = new URL(link.href);
    if (url.origin !== location.origin || url.searchParams.has("ref")) return;
    url.searchParams.set("ref", ref);
    link.href = url.pathname + url.search + url.hash;
  }, true);
}
