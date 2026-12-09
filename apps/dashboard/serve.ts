/**
 * Zero-dependency static server for the judge dashboard.
 *   /                     -> apps/dashboard/index.html
 *   /verify-chain.js      -> apps/dashboard/verify-chain.js (audit-chain verifier the page imports)
 *   /sample-run.json      -> apps/dashboard/sample-run.json
 *   /run.json             -> <repo>/data/runs/latest/run.json (404 if missing)
 *   /runs/<name>/run.json -> <repo>/data/runs/<name>/run.json (name: /^[a-z0-9-]+$/)
 * Run: pnpm --filter @trusted-checkout/dashboard start   (PORT env, default 4000)
 */
import { createServer, type ServerResponse } from "node:http";
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(here, "..", "..");
const runsDir = join(repoRoot, "data", "runs");
const port = Number(process.env.PORT ?? 4000);

const TYPES = { html: "text/html; charset=utf-8", json: "application/json; charset=utf-8", js: "text/javascript; charset=utf-8" } as const;

async function sendFile(res: ServerResponse, path: string, type: keyof typeof TYPES): Promise<void> {
  try {
    const body = await readFile(path);
    res.writeHead(200, { "content-type": TYPES[type], "cache-control": "no-store", "x-content-type-options": "nosniff" });
    res.end(body);
  } catch {
    notFound(res);
  }
}

function notFound(res: ServerResponse): void {
  res.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
  res.end("not found\n");
}

const server = createServer((req, res) => {
  if (req.method !== "GET" && req.method !== "HEAD") {
    res.writeHead(405, { allow: "GET, HEAD" });
    res.end();
    return;
  }
  const path = new URL(req.url ?? "/", "http://localhost").pathname;
  if (path === "/" || path === "/index.html") return void sendFile(res, join(here, "index.html"), "html");
  if (path === "/verify-chain.js") return void sendFile(res, join(here, "verify-chain.js"), "js");
  if (path === "/sample-run.json") return void sendFile(res, join(here, "sample-run.json"), "json");
  if (path === "/run.json") return void sendFile(res, join(runsDir, "latest", "run.json"), "json");
  const m = /^\/runs\/([a-z0-9-]+)\/run\.json$/.exec(path);
  if (m) return void sendFile(res, join(runsDir, m[1], "run.json"), "json");
  notFound(res);
});

server.listen(port, () => {
  console.log(`Trusted Checkout dashboard: http://localhost:${port}/`);
  console.log(`  serving run from ${join(runsDir, "latest", "run.json")} (falls back to sample data)`);
});
