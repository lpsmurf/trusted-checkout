/**
 * npm run dashboard:publish : copies the dashboard and the latest run into the store's public
 * folder so the deployed store serves it at /dashboard/. Refuses a run whose chain does not
 * verify. The run file holds no secrets (delivery codes are hashes only). Redeploy after.
 */
import { cpSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { readJsonl, verifyChain } from "@trusted-checkout/audit-passport";

const src = process.argv[2] ?? "data/runs/latest";
const v = verifyChain(readJsonl(`${src}/events.jsonl`));
if (!v.ok) { console.error(`refusing: chain broken at #${v.index}`); process.exit(2); }
const run = readFileSync(`${src}/run.json`, "utf8");
if (/SIM-ESIM-|TESTNET-(ESIM|TOPUP|GIFT_CARD)-[0-9A-F]{8}/.test(run)) { console.error("refusing: run.json contains a delivery code"); process.exit(2); }
const out = "apps/store-api/public/dashboard";
mkdirSync(out, { recursive: true });
cpSync("apps/dashboard/index.html", `${out}/index.html`);
cpSync("apps/dashboard/sample-run.json", `${out}/sample-run.json`);
writeFileSync(`${out}/run.json`, run);
console.log(`published ${src} (${v.count} events, head ${v.head.slice(0, 16)}…) to ${out}/ — commit and redeploy the store`);
