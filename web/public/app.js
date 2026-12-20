import { fmt, lang, serverError, setupSwitch, t } from "/i18n.js";
import { setupGuide } from "/ui.js";
import "/ref.js";

const $ = id => document.getElementById(id);
const pct = (part, whole) => whole ? Math.round((1 - part / whole) * 1000) / 10 : 0;
const money = usd => usd >= 1 ? `$${usd.toFixed(2)}` : `$${usd.toFixed(3)}`;
const el = (tag, props = {}, ...children) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children.filter(c => c !== undefined && c !== null));
  return node;
};

const bucketColor = {
  scripts_styles: "--b-scripts", chrome_nav: "--b-chrome", ads_recommendations: "--b-ads", main_content: "--b-main",
};
const bucketName = bucket => t(`bucket.${bucket}`);

// The status line keeps its message key, so a language switch can redraw it.
let statusState = { key: "", vars: {}, raw: "", error: false };
function status(state) {
  statusState = { key: "", vars: {}, raw: "", error: false, ...state };
  $("status").textContent = statusState.key ? t(statusState.key, statusState.vars) : serverError(statusState.raw);
  $("status").classList.toggle("error", statusState.error);
}

let current; // the result on screen, redrawn when the language changes
function render(data) {
  current = data;
  const tk = data.tokens;
  const read = tk.read ?? tk.outline;
  const perThousand = tokens => tokens / 1_000_000 * data.pricing.pricePerMillionInputTokens * 1000;

  $("result-title").textContent = data.title || data.url;
  $("result-url").textContent = data.url;
  $("result-url").href = data.url;
  $("flags").textContent = (data.partialReasons ?? []).map(r => `⚠ ${t(`partial.${r}`)}`).join(" · ");

  const vsMarkdown = pct(read, tk.markdown);
  $("saved-pct").textContent = vsMarkdown > 0 ? `${vsMarkdown}%` : t("fullPage");
  $("saved-label").textContent = vsMarkdown > 0 ? t("fewerThanMarkdown") : "";
  $("saved-note").textContent = tk.read === undefined ? t("outlineOnlyNote")
    : vsMarkdown > 0 ? t("vsRaw", { pct: pct(read, tk.raw) }) : t("shortPage");

  const rows = [
    [t("row.raw"), tk.raw, false],
    [t("row.markdown"), tk.markdown, false],
    [tk.read === undefined ? t("row.outline") : t("row.ours"), read, true],
  ];
  const max = Math.max(...rows.map(r => r[1]));
  $("compare").replaceChildren(...rows.map(([name, tokens, ours]) => el("div", { className: `row${ours ? " ours" : ""}` },
    el("span", { className: "name", textContent: name }),
    el("span", { className: "bar", ariaHidden: "true" }, el("span", { className: "fill", style: `width:${Math.max(0.4, tokens / max * 100)}%` })),
    el("span", { className: "num" }, t("tokens", { n: fmt(tokens) }), el("small", { textContent: t("perThousand", { usd: money(perThousand(tokens)) }) })),
  )));
  $("price-note").textContent = t("priceNote", { price: data.pricing.pricePerMillionInputTokens, model: data.pricing.model, tokenizer: data.tokenizer });

  const total = data.buckets.reduce((sum, b) => sum + b.tokens, 0) || 1;
  $("buckets").replaceChildren(...data.buckets.map(b => el("span", {
    title: `${bucketName(b.bucket)}: ${t("tokens", { n: fmt(b.tokens) })}`,
    style: `flex:${b.tokens / total};background:var(${bucketColor[b.bucket] ?? "--muted"})`,
  })));
  $("buckets").setAttribute("aria-label", data.buckets.map(b => `${bucketName(b.bucket)} ${b.pctOfRaw}%`).join(", "));
  $("bucket-legend").replaceChildren(...data.buckets.map(b => el("li", {},
    el("i", { style: `background:var(${bucketColor[b.bucket] ?? "--muted"})` }),
    `${bucketName(b.bucket)} ${b.pctOfRaw}% · ${fmt(b.tokens)}`)));

  $("outline-cost").textContent = t("tokensParen", { n: fmt(tk.outline) });
  $("outline").replaceChildren(...data.sections.map(s => el("li", { className: `l${s.level}` },
    el("span", { textContent: s.heading.replace(/#(?=$| —| \()/g, "") || "(intro)" }), el("span", { className: "t", textContent: fmt(s.tokenCount) }))));
  $("outline-more").textContent = data.sectionCount > data.sections.length
    ? t("firstSections", { shown: data.sections.length, total: data.sectionCount }) : "";

  if (data.read) {
    $("read-cost").textContent = t("tokensParen", { n: fmt(tk.read) });
    const how = `${data.read.strategy === "full" ? t("sentFull") : t("sentSections")}${data.read.reason ? ` (${data.read.reason})` : ""}`;
    $("read-reason").textContent = t("readReason", { question: data.question, how });
    $("excerpt").textContent = data.read.excerpt + (data.read.excerpt.endsWith("…") ? `\n\n${t("excerptCut")}` : "");
  } else {
    $("read-cost").textContent = "";
    $("read-reason").textContent = "";
    $("excerpt").textContent = t("noQuestion");
  }
  $("license").replaceChildren();
  if (data.sample) {
    const link = el("a", { href: data.sample.licenseUrl, textContent: data.sample.license, target: "_blank", rel: "noopener noreferrer" });
    const [before, after] = t("license", { link: "\u0000", date: new Date(data.fetchedAt).toISOString().slice(0, 10) }).split("\u0000");
    $("license").append(before, link, after);
  }
  $("result").hidden = false;
}

let quiet = true; // the first sample loads on arrival without scrolling the page
async function run(load, labelKey) {
  $("go").disabled = true;
  status({ key: labelKey });
  try {
    render(await load());
    status({});
    if (quiet) quiet = false;
    else $("result").scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" });
  } catch (error) {
    status(error.statusKey ? { key: error.statusKey, vars: error.vars, error: true } : { raw: error.message, error: true });
  } finally {
    $("go").disabled = false;
  }
}

async function json(response) {
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    if (body.error) throw new Error(body.error);
    throw Object.assign(new Error(`Request failed (${response.status})`), { statusKey: "requestFailed", vars: { status: response.status } });
  }
  return body;
}

const samples = await fetch("/samples/index.json").then(json).catch(() => []);
function drawSamples() {
  const pressed = document.querySelector('.sample[aria-pressed="true"]')?.dataset.id;
  $("samples").replaceChildren(...samples.map(sample => {
    const button = el("button", { type: "button", className: "sample", ariaPressed: String(sample.id === pressed) },
      el("strong", { textContent: t(`family.${sample.id}`) }), el("span", { textContent: sample.title }));
    button.dataset.id = sample.id;
    button.addEventListener("click", () => {
      document.querySelectorAll(".sample").forEach(b => b.setAttribute("aria-pressed", String(b === button)));
      $("url").value = sample.url;
      $("question").value = sample.question;
      run(() => fetch(`/samples/${sample.id}.json`).then(json), "loadingSample");
    });
    return button;
  }));
}

$("form").addEventListener("submit", event => {
  event.preventDefault();
  document.querySelectorAll(".sample").forEach(b => b.setAttribute("aria-pressed", "false"));
  const url = $("url").value.trim();
  const question = $("question").value.trim();
  run(() => fetch("/api/xray", { method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ url, question }) }).then(json), "fetching");
});

// Beta sign-up: the owner reads the list and sends each person the start link by hand.
const betaForm = $("beta-form");
let betaState = { key: "", raw: "", error: false };
let signedUp = "";
function betaStatus(state) {
  betaState = { key: "", raw: "", error: false, ...state };
  $("beta-status").textContent = betaState.key ? t(betaState.key) : serverError(betaState.raw);
  $("beta-status").classList.toggle("error", betaState.error);
}
function drawDone() {
  if (signedUp) $("beta-done-body").textContent = t("beta.doneBody", { email: signedUp });
}
betaForm.addEventListener("submit", async event => {
  event.preventDefault();
  const email = $("beta-email").value.trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    betaStatus({ key: "beta.needEmail", error: true });
    return $("beta-email").focus();
  }
  if (!$("beta-consent").checked) {
    betaStatus({ key: "beta.needConsent", error: true });
    return $("beta-consent").focus();
  }
  $("beta-submit").disabled = true;
  betaStatus({ key: "beta.sending" });
  try {
    await fetch("/api/beta", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({
      email, use: $("beta-use").value.trim(), consent: true, website: $("beta-website").value, lang,
    }) }).then(json);
    signedUp = email;
    drawDone();
    betaStatus({});
    betaForm.hidden = true;
    $("beta-done").hidden = false;
    $("beta-done").focus();
  } catch (error) {
    betaStatus(error.statusKey ? { key: error.statusKey, error: true } : { raw: error.message, error: true });
  } finally {
    $("beta-submit").disabled = false;
  }
});
$("beta-again").addEventListener("click", () => {
  betaForm.reset();
  signedUp = "";
  $("beta-done").hidden = true;
  betaForm.hidden = false;
  $("beta-email").focus();
});

const guide = setupGuide("home", [
  { key: "guide.home.1" },
  { key: "guide.home.2", target: "#samples" },
  { key: "guide.home.3", target: "#compare" },
  { key: "guide.home.4", target: ".hero .btn.secondary" },
]);

setupSwitch("home.title", () => {
  drawSamples();
  if (current) render(current);
  if (statusState.key || statusState.raw) status(statusState);
  if (betaState.key || betaState.raw) betaStatus(betaState);
  drawDone();
  guide.redraw();
});
drawSamples();
if (samples[0]) document.querySelector(".sample")?.click();
