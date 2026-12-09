/**
 * npm run submission:verify [-- --online]
 * Checks the submission is complete and honest: docs present, demo runs verified, no secrets
 * tracked by git, every explorer link in README/SUBMISSION is a well-formed testnet tx;
 * with --online each tx is read back from a Concordium testnet node (finalized + success).
 */
import { readFileSync, existsSync } from "node:fs";
import { execSync } from "node:child_process";
import { readJsonl, verifyChain, validatePassport } from "@trusted-checkout/audit-passport";

let fails = 0;
const ok = (c: boolean, msg: string) => { console.log(`${c ? "✓" : "✗"} ${msg}`); if (!c) fails++; };

for (const f of ["README.md", "docs/architecture.md", "docs/mainnet-plan.md", "docs/eu-ai-act-article-12.md", "docs/payroll.md", "docs/demo-script.md", "docs/SUBMISSION.md", ".env.example", "LICENSE", "specs/002-mandated-checkout/spec.md", "specs/002-mandated-checkout/tasks.md", "data/mandate.json", "data/buyer-agent-card.json", "data/seller-agent-cards.json"])
  ok(existsSync(f), `exists: ${f}`);

for (const run of ["full", "happy", "unverified", "quote-drift", "over-budget"]) {
  const dir = `data/runs/${run}`;
  if (!existsSync(`${dir}/events.jsonl`)) { ok(false, `demo run ${run} present (run npm run demo:all)`); continue; }
  const v = verifyChain(readJsonl(`${dir}/events.jsonl`));
  const p = JSON.parse(readFileSync(`${dir}/passport.json`, "utf8"));
  ok(v.ok && validatePassport(p).ok && p.eventChainHead === (v.ok ? v.head : ""), `demo run ${run}: chain verifies, passport valid (${p.finalState})`);
}

const tracked = execSync("git ls-files", { encoding: "utf8" }).split("\n");
const risky = tracked.filter((f) => /(^|\/)\.env($|\.)(?!example)|\.export$|wallet.*\.json$|delivery-secret|settlement-ledger/.test(f));
ok(risky.length === 0, `no secrets tracked by git${risky.length ? ": " + risky.join(", ") : ""}`);
const grep = execSync(`git grep -nIE '"signKey"\\s*:\\s*"[0-9a-f]{64}"|PRIVATE_KEY=[0-9a-f]{64}' -- . ':!*.test.ts' || true`, { encoding: "utf8" }).trim();
ok(!grep, "no private keys in tracked files");

const text = ["README.md", "docs/SUBMISSION.md"].filter(existsSync).map((f) => readFileSync(f, "utf8")).join("\n");
const links = [...new Set([...text.matchAll(/https:\/\/ccdexplorer\.io\/testnet\/transaction\/([0-9a-zA-Z]+)/g)].map((m) => m[1]))];
ok(links.length > 0, `${links.length} explorer link(s) found`);
for (const h of links) ok(/^[0-9a-f]{64}$/.test(h), `well-formed tx hash ${h.slice(0, 12)}…`);

if (process.argv.includes("--online")) {
  const { grpcClient, verifyTransaction } = await import("@trusted-checkout/settlement");
  const client = grpcClient(process.env.CONCORDIUM_NODE_URL);
  for (const h of links) {
    try { const r = await verifyTransaction(client as any, h); ok(r.finalized && r.success, `on chain: ${h.slice(0, 12)}… finalized=${r.finalized} success=${r.success} ${r.summaryType ?? ""}`); }
    catch (e) { ok(false, `on chain: ${h.slice(0, 12)}… ${(e as Error).message}`); }
  }
} else console.log("  ⚠ tx links were NOT read back from the chain; run with --online before submitting");

console.log(fails ? `\n${fails} check(s) failed` : "\nsubmission checks passed");
process.exit(fails ? 1 : 0);
