/**
 * npm run dashboard:publish : copies the dashboard and the latest run into the store's public
 * folder so the deployed store serves it at /dashboard/. Refuses a run whose chain does not
 * verify, or (without --allow-simulated) one with no verified REAL payment. The run file holds no secrets (delivery codes are hashes only). Redeploy after.
 */
import { cpSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { readJsonl, verifyChain, validatePassport } from "@trusted-checkout/audit-passport";

const args = process.argv.slice(2);
const allowSimulated = args.includes("--allow-simulated");
const src = args.find((a) => !a.startsWith("--")) ?? "data/runs/latest";
const v = verifyChain(readJsonl(`${src}/events.jsonl`));
if (!v.ok) { console.error(`refusing: chain broken at #${v.index}`); process.exit(2); }
const run = readFileSync(`${src}/run.json`, "utf8");
// run.json is what the dashboard shows: its own events, passport and anchor must agree with the verified chain.
const parsed = JSON.parse(run);
const rv = verifyChain(parsed.events ?? []);
if (!rv.ok || rv.head !== v.head || rv.count !== v.count) { console.error("refusing: run.json events differ from events.jsonl"); process.exit(2); }
const pv = validatePassport(parsed.passport);
if (!pv.ok) { console.error("refusing: run.json passport invalid:", pv.errors); process.exit(2); }
if (parsed.passport.eventChainHead !== v.head) { console.error("refusing: passport head does not match the chain"); process.exit(2); }
if (parsed.anchor && parsed.anchor.chainHead !== v.head) { console.error("refusing: anchor head does not match the chain"); process.exit(2); }
for (const it of parsed.integrations ?? []) {
  if (it.mode === "REAL" && it.verified === undefined && /settlement|anchor/i.test(it.name)) { console.error(`refusing: integration "${it.name}" says REAL without a verified flag`); process.exit(2); }
}
// The deployed dashboard is the judges' evidence: it shows a run whose x402 payment is REAL unless told otherwise.
const realPayment = (parsed.integrations ?? []).some((i: { name?: string; mode?: string; verified?: boolean }) => /x402 settlement/i.test(i.name ?? "") && i.mode === "REAL" && i.verified !== false);
if (!realPayment && !allowSimulated) { console.error("refusing: this run has no verified REAL x402 payment (pass --allow-simulated to publish it anyway)"); process.exit(2); }
if (/SIM-ESIM-|TESTNET-(ESIM|TOPUP|GIFT_CARD)-[0-9A-F]{8}/.test(run)) { console.error("refusing: run.json contains a delivery code"); process.exit(2); }
const out = "apps/store-api/public/dashboard";
mkdirSync(out, { recursive: true });
cpSync("apps/dashboard/index.html", `${out}/index.html`);
cpSync("apps/dashboard/verify-chain.js", `${out}/verify-chain.js`);
cpSync("apps/dashboard/sample-run.json", `${out}/sample-run.json`);
writeFileSync(`${out}/run.json`, run);
console.log(`published ${src} (${v.count} events, head ${v.head.slice(0, 16)}…) to ${out}/ — commit and redeploy the store`);
