const $ = id => document.getElementById(id);
const fmt = n => n.toLocaleString("en-US");
const pct = (part, whole) => whole ? Math.round((1 - part / whole) * 1000) / 10 : 0;
const money = usd => usd >= 1 ? `$${usd.toFixed(2)}` : `$${usd.toFixed(3)}`;
const el = (tag, props = {}, ...children) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children.filter(c => c !== undefined && c !== null));
  return node;
};

const bucketNames = {
  scripts_styles: ["Scripts & styles", "--b-scripts"],
  chrome_nav: ["Navigation & page chrome", "--b-chrome"],
  ads_recommendations: ["Ads & recommendations", "--b-ads"],
  main_content: ["Main content", "--b-main"],
};
const partialText = {
  truncated: "Page was larger than 5 MB and was cut off",
  login_wall: "Looks like a login wall",
  blocked: "The site may have blocked the request",
  js_required: "Page needs JavaScript; this site reads static HTML only",
  thin_content: "Very little readable content",
};

// Remote MCP config, pointing at this deployment.
const endpoint = `${location.origin}/mcp`;
$("cmd-claude").textContent = `claude mcp add --transport http token-xray ${endpoint}`;
$("cmd-json").textContent = JSON.stringify({ mcpServers: { "token-xray": { type: "http", url: endpoint } } }, null, 2);
document.querySelectorAll("[data-copy]").forEach(button => button.addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText($(button.dataset.copy).textContent);
    button.textContent = "Copied";
  } catch {
    button.textContent = "Select and copy";
  }
  setTimeout(() => { button.textContent = "Copy"; }, 1600);
}));

function status(text, error = false) {
  $("status").textContent = text;
  $("status").classList.toggle("error", error);
}

function render(data) {
  const t = data.tokens;
  const read = t.read ?? t.outline;
  const perThousand = tokens => tokens / 1_000_000 * data.pricing.pricePerMillionInputTokens * 1000;

  $("result-title").textContent = data.title || data.url;
  $("result-url").textContent = data.url;
  $("result-url").href = data.url;
  $("flags").textContent = (data.partialReasons ?? []).map(r => `⚠ ${partialText[r] ?? r}`).join(" · ");

  const vsMarkdown = pct(read, t.markdown);
  $("saved-pct").textContent = vsMarkdown > 0 ? `${vsMarkdown}%` : "Full page";
  $("saved-label").textContent = vsMarkdown > 0 ? "fewer tokens than the full Markdown" : "";
  $("saved-note").textContent = t.read === undefined
    ? "Outline only. Add a question to see what the MCP would send for it."
    : vsMarkdown > 0
      ? `${pct(read, t.raw)}% fewer than the raw HTML an agent's fetch tool would pass along.`
      : "This page is short enough that sending it whole is the cheaper, safer read. The MCP decides that per question.";

  const rows = [
    ["Raw HTML", t.raw, false],
    ["Full Markdown", t.markdown, false],
    [t.read === undefined ? "Outline (inspect_outline)" : "Token X-Ray (read_adaptive)", read, true],
  ];
  const max = Math.max(...rows.map(r => r[1]));
  $("compare").replaceChildren(...rows.map(([name, tokens, ours]) => el("div", { className: `row${ours ? " ours" : ""}` },
    el("span", { className: "name", textContent: name }),
    el("span", { className: "bar", ariaHidden: "true" }, el("span", { className: "fill", style: `width:${Math.max(0.4, tokens / max * 100)}%` })),
    el("span", { className: "num" }, `${fmt(tokens)} tokens`, el("small", { textContent: `${money(perThousand(tokens))} per 1,000 reads` })),
  )));
  $("price-note").textContent = `Priced at $${data.pricing.pricePerMillionInputTokens} per million input tokens (${data.pricing.model}). Tokenizer ${data.tokenizer}.`;

  const total = data.buckets.reduce((sum, b) => sum + b.tokens, 0) || 1;
  $("buckets").replaceChildren(...data.buckets.map(b => el("span", {
    title: `${bucketNames[b.bucket]?.[0] ?? b.bucket}: ${fmt(b.tokens)} tokens`,
    style: `flex:${b.tokens / total};background:var(${bucketNames[b.bucket]?.[1] ?? "--muted"})`,
  })));
  $("buckets").setAttribute("aria-label", data.buckets.map(b => `${bucketNames[b.bucket]?.[0]} ${b.pctOfRaw}%`).join(", "));
  $("bucket-legend").replaceChildren(...data.buckets.map(b => el("li", {},
    el("i", { style: `background:var(${bucketNames[b.bucket]?.[1] ?? "--muted"})` }),
    `${bucketNames[b.bucket]?.[0] ?? b.bucket} ${b.pctOfRaw}% · ${fmt(b.tokens)}`)));

  $("outline-cost").textContent = `(${fmt(t.outline)} tokens)`;
  $("outline").replaceChildren(...data.sections.map(s => el("li", { className: `l${s.level}` },
    el("span", { textContent: s.heading.replace(/#(?=$| —| \()/g, "") || "(intro)" }), el("span", { className: "t", textContent: fmt(s.tokenCount) }))));
  $("outline-more").textContent = data.sectionCount > data.sections.length ? `First ${data.sections.length} of ${data.sectionCount} sections.` : "";

  if (data.read) {
    $("read-cost").textContent = `(${fmt(t.read)} tokens)`;
    $("read-reason").textContent = `Question: “${data.question}” · ${data.read.strategy === "full" ? "sent the full page" : "sent the matching sections"}${data.read.reason ? ` (${data.read.reason})` : ""}`;
    $("excerpt").textContent = data.read.excerpt + (data.read.excerpt.endsWith("…") ? "\n\n[first 4,000 characters shown]" : "");
  } else {
    $("read-cost").textContent = "";
    $("read-reason").textContent = "";
    $("excerpt").textContent = "No question given.";
  }
  $("license").replaceChildren();
  if (data.sample) {
    $("license").append("Sample content © its authors, ", el("a", { href: data.sample.licenseUrl, textContent: data.sample.license, target: "_blank", rel: "noopener noreferrer" }),
      `. Measured ${new Date(data.fetchedAt).toISOString().slice(0, 10)}.`);
  }
  $("result").hidden = false;
}

let quiet = true; // the first sample loads on arrival without scrolling the page
async function run(load, label) {
  $("go").disabled = true;
  status(label);
  try {
    render(await load());
    status("");
    if (quiet) quiet = false;
    else $("result").scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" });
  } catch (error) {
    status(error.message, true);
  } finally {
    $("go").disabled = false;
  }
}

async function json(response) {
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body.error ?? `Request failed (${response.status})`);
  return body;
}

const samples = await fetch("/samples/index.json").then(json).catch(() => []);
$("samples").replaceChildren(...samples.map(sample => {
  const button = el("button", { type: "button", className: "sample", ariaPressed: "false" },
    el("strong", { textContent: sample.family }), el("span", { textContent: sample.title }));
  button.addEventListener("click", () => {
    document.querySelectorAll(".sample").forEach(b => b.setAttribute("aria-pressed", String(b === button)));
    $("url").value = sample.url;
    $("question").value = sample.question;
    run(() => fetch(`/samples/${sample.id}.json`).then(json), "Loading sample…");
  });
  return button;
}));

$("form").addEventListener("submit", event => {
  event.preventDefault();
  document.querySelectorAll(".sample").forEach(b => b.setAttribute("aria-pressed", "false"));
  const url = $("url").value.trim();
  const question = $("question").value.trim();
  run(() => fetch("/api/xray", { method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ url, question }) }).then(json), "Fetching and measuring the page… (up to 15 s)");
});

if (samples[0]) document.querySelector(".sample")?.click();
