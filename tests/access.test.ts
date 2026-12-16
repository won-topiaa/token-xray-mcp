import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createServer, type IncomingHttpHeaders, type Server } from "node:http";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { analyze } from "../src/core/analyzer.js";
import { RendererUnavailableError, type Renderer } from "../src/core/access.js";

const article = `<main><h1>Rendered</h1><p>${"Client-rendered article text with real content. ".repeat(40)}</p></main>`;
const shell = `<html><head><title>App</title><script src="/bundle.js"></script></head><body><div id="root"></div>
<noscript>You need to enable JavaScript to run this app.</noscript></body></html>`;

let server: Server;
let base: string;
let other: string;
const seen: { path: string; headers: IncomingHttpHeaders }[] = [];

beforeAll(async () => {
  server = createServer((req, res) => {
    seen.push({ path: req.url ?? "", headers: req.headers });
    const send = (status: number, body: string, headers: Record<string, string> = {}) => {
      res.writeHead(status, { "content-type": "text/html", ...headers });
      res.end(body);
    };
    if (req.url === "/shell") return send(200, shell);
    if (req.url === "/forbidden") return send(403, "<h1>Forbidden</h1>");
    if (req.url === "/private") return req.headers.cookie === "session=ok" ? send(200, article) : send(200, "<title>Sign in</title><main><form><input type=password></form></main>");
    if (req.url === "/hop") return send(302, "", { location: `${other}/landing` });
    if (req.url === "/landing") return send(200, article);
    send(404, "missing");
  });
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as { port: number };
  base = `http://127.0.0.1:${port}`;
  other = `http://localhost:${port}`;
});
afterAll(() => new Promise<void>(resolve => server.close(() => resolve())));

describe("page access", () => {
  it("renders a JavaScript shell only in auto mode and reports why", async () => {
    const calls: string[] = [];
    const renderer: Renderer = async url => (calls.push(url), { html: article, url });
    const plain = await analyze(`${base}/shell`, { render: "never", renderer });
    expect(plain.partialReasons).toContain("js_required");
    expect(calls).toEqual([]);
    const rendered = await analyze(`${base}/shell`, { renderer });
    expect(calls).toEqual([`${base}/shell`]);
    expect(rendered.access.rendered).toBe(true);
    expect(rendered.partialReasons).toEqual([]);
    expect(rendered.markdown).toContain("Client-rendered article text");
  });

  it("does not render pages that are already readable", async () => {
    const renderer: Renderer = async () => { throw new Error("should not render"); };
    const report = await analyze(`${base}/landing`, { renderer });
    expect(report.access.rendered).toBe(false);
    expect(report.partial).toBe(false);
  });

  it("falls back to rendering on HTTP 403 and explains a missing renderer", async () => {
    const rendered = await analyze(`${base}/forbidden`, { renderer: async url => ({ html: article, url }) });
    expect(rendered.access.rendered).toBe(true);
    const unavailable: Renderer = async () => { throw new RendererUnavailableError("install playwright"); };
    await expect(analyze(`${base}/forbidden`, { renderer: unavailable })).rejects.toThrow(/HTTP 403; install playwright/);
    const shellOnly = await analyze(`${base}/shell`, { renderer: unavailable });
    expect(shellOnly.partialReasons).toContain("js_required");
    expect(shellOnly.access.note).toBe("install playwright");
  });

  it("sends configured credentials only to their host, including across redirects", async () => {
    const dir = mkdtempSync(join(tmpdir(), "xray-auth-"));
    const file = join(dir, "auth.json");
    writeFileSync(file, JSON.stringify({ "127.0.0.1": { headers: { cookie: "session=ok" } } }));
    const previous = process.env.TOKEN_XRAY_AUTH_FILE;
    process.env.TOKEN_XRAY_AUTH_FILE = file;
    try {
      const anonymous = await analyze(`${other}/private`, { render: "never" });
      expect(anonymous.partialReasons).toContain("login_wall");
      const signedIn = await analyze(`${base}/private`, { render: "never" });
      expect(signedIn.access.authenticated).toBe(true);
      expect(signedIn.partial).toBe(false);
      seen.length = 0;
      await analyze(`${base}/hop`, { render: "never" });
      expect(seen.map(s => [s.path, s.headers.cookie])).toEqual([["/hop", "session=ok"], ["/landing", undefined]]);
    } finally {
      if (previous === undefined) delete process.env.TOKEN_XRAY_AUTH_FILE;
      else process.env.TOKEN_XRAY_AUTH_FILE = previous;
    }
  });

  it("renders a real client-side page with Playwright", async () => {
    const page = `<html><body><div id="root"></div><script>
      document.getElementById("root").innerHTML = "<main><h1>Live</h1><p>${"Text inserted by script. ".repeat(30)}</p></main>";
    </script></body></html>`;
    const local = createServer((_, res) => { res.writeHead(200, { "content-type": "text/html" }); res.end(page); });
    await new Promise<void>(resolve => local.listen(0, "127.0.0.1", resolve));
    try {
      const report = await analyze(`http://127.0.0.1:${(local.address() as { port: number }).port}/`, { timeoutMs: 20_000 });
      if (report.access.note?.includes("playwright") || report.access.note?.includes("Chromium")) return;
      expect(report.access.rendered).toBe(true);
      expect(report.markdown).toContain("Text inserted by script.");
    } finally {
      await new Promise<void>(resolve => local.close(() => resolve()));
    }
  }, 30_000);
});
