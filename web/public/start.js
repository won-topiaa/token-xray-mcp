import { setupSwitch } from "/i18n.js";
import { setupCopy, setupGuide } from "/ui.js";
import { ref } from "/ref.js";

// Connection settings, pointing at this deployment.
// A link from a community post (?ref=n8n) keeps its channel in the address, so later reads count for it.
const endpoint = `${location.origin}/mcp${ref ? `?ref=${ref}` : ""}`;
const config = JSON.stringify({ mcpServers: { "token-xray": { type: "http", url: endpoint } } }, null, 2);
document.getElementById("endpoint").textContent = endpoint;
document.getElementById("cmd-claude").textContent = `claude mcp add --transport http token-xray ${ref ? `"${endpoint}"` : endpoint}`;
document.getElementById("cmd-cursor").textContent = JSON.stringify({ mcpServers: { "token-xray": { url: endpoint } } }, null, 2);
document.getElementById("cmd-json").textContent = config;
document.getElementById("cmd-flowise").textContent = JSON.stringify({ url: endpoint }, null, 2);

// Tool tabs: arrow keys move between them, as in any tab list.
const tabs = [...document.querySelectorAll('[role="tab"]')];
function select(tab) {
  for (const other of tabs) {
    const on = other === tab;
    other.setAttribute("aria-selected", String(on));
    other.tabIndex = on ? 0 : -1;
    document.getElementById(other.getAttribute("aria-controls")).hidden = !on;
  }
}
tabs.forEach((tab, i) => {
  tab.addEventListener("click", () => select(tab));
  tab.addEventListener("keydown", event => {
    const step = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
    if (!step) return;
    const next = tabs[(i + step + tabs.length) % tabs.length];
    select(next);
    next.focus();
  });
});
select(tabs[0]);

setupCopy();
const guide = setupGuide("start", [
  { key: "guide.start.1" },
  { key: "guide.start.2", target: "#step-connect" },
  { key: "guide.start.3", target: "#step-ask" },
]);
setupSwitch("start.title", () => guide.redraw());
