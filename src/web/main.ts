#!/usr/bin/env node
// Entry point for Amplify's Node.js adapter: it starts listening as soon as it loads.
import { resolve } from "node:path";
import { createWebServer } from "./server.js";

const port = Number(process.env.PORT ?? 3000);
const host = process.env.HOST ?? "127.0.0.1";
// WEB_STATIC_DIR serves the page locally; on Amplify the CDN serves it.
const staticRoot = process.env.WEB_STATIC_DIR ? resolve(process.env.WEB_STATIC_DIR) : undefined;
createWebServer(staticRoot).listen(port, host, () => console.log(`token-xray web on http://${host}:${port}`));
