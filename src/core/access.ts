import { readFileSync } from "node:fs";

export interface HostAuth {
  scope?: string;
  headers?: Record<string, string>;
  storageState?: string;
}

export interface RenderedPage {
  html: string;
  url: string;
}

export type Renderer = (url: string, options: { storageState?: string; timeoutMs: number }) => Promise<RenderedPage>;

export class RendererUnavailableError extends Error {}

const hostMatches = (host: string, key: string) => host === key || host.endsWith(`.${key}`);

/**
 * Credentials come only from a local file named by TOKEN_XRAY_AUTH_FILE, keyed by host:
 * { "example.com": { "headers": { "cookie": "..." }, "storageState": "/abs/state.json" } }
 * A key also covers its subdomains. Credentials are never sent to any other host.
 */
export function authFor(url: string, file = process.env.TOKEN_XRAY_AUTH_FILE): HostAuth | undefined {
  if (!file) return undefined;
  let host: string;
  try {
    host = new URL(url).hostname.toLowerCase();
  } catch {
    return undefined;
  }
  const config = JSON.parse(readFileSync(file, "utf8")) as Record<string, HostAuth>;
  const key = Object.keys(config)
    .filter(candidate => hostMatches(host, candidate.toLowerCase()))
    .sort((a, b) => b.length - a.length)[0];
  return key ? { ...config[key], scope: key.toLowerCase() } : undefined;
}

export function sameAuthScope(from: string, to: string, file = process.env.TOKEN_XRAY_AUTH_FILE) {
  const scope = authFor(from, file)?.scope;
  return scope !== undefined && scope === authFor(to, file)?.scope;
}

export const playwrightRenderer: Renderer = async (url, { storageState, timeoutMs }) => {
  let chromium: typeof import("playwright").chromium;
  try {
    ({ chromium } = await import("playwright"));
  } catch {
    throw new RendererUnavailableError("JavaScript rendering needs the optional `playwright` package");
  }
  let browser;
  try {
    browser = await chromium.launch();
  } catch (error) {
    throw new RendererUnavailableError(`Chromium could not start: ${error instanceof Error ? error.message.split("\n")[0] : error}`);
  }
  try {
    const context = await browser.newContext({ ...(storageState ? { storageState } : {}) });
    const page = await context.newPage();
    await page.goto(url, { waitUntil: "domcontentloaded", timeout: timeoutMs });
    await page.waitForLoadState("networkidle", { timeout: Math.min(5_000, timeoutMs) }).catch(() => undefined);
    return { html: await page.content(), url: page.url() };
  } finally {
    await browser.close();
  }
};
