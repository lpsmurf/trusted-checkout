/**
 * Anchors the head of a purchase's audit event chain on Concordium testnet (RegisterData
 * "TC1:<head>", hash only, no PII) and records the result in the Accountability Passport.
 *
 *   ANCHOR_MODE=real ANCHOR_WALLET=./anchor.export tsx scripts/anchor-audit.ts [events.jsonl] [passport.json]
 *
 * Without ANCHOR_MODE=real (or without a signer) the anchor is SIMULATED and says so.
 * A broken chain, or a passport whose head/count disagree with the events, is never anchored.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { readJsonl, verifyChain } from "@trusted-checkout/audit-passport";
import { makeAnchorFromEnv } from "@trusted-checkout/settlement";

const eventsPath = process.argv[2] ?? "data/runs/latest/events.jsonl";
const passportPath = process.argv[3] ?? "data/runs/latest/passport.json";
const runDir = dirname(passportPath);
const anchorPath = join(runDir, "anchor.json");
const runPath = join(runDir, "run.json");

async function main() {
  const events = readJsonl(eventsPath);
  const check = verifyChain(events);
  if (!check.ok) {
    console.error(`Audit chain BROKEN at index ${check.index} (event ${check.eventId}): ${check.reason}. Not anchoring.`);
    process.exit(2);
  }
  const passport = JSON.parse(readFileSync(passportPath, "utf8"));
  if (passport.eventChainHead !== check.head || passport.eventCount !== check.count) {
    console.error(`Passport does not match the events (passport head ${passport.eventChainHead}/${passport.eventCount}, events ${check.head}/${check.count}). Not anchoring.`);
    process.exit(2);
  }
  console.log(`Audit chain OK: ${check.count} events, head ${check.head}`);

  const { anchor, why } = makeAnchorFromEnv(process.env);
  console.log(`Anchor mode: ${why}`);
  const result = await anchor.anchor(check.head, String(passport.purchaseId ?? ""));

  writeFileSync(anchorPath, JSON.stringify(result, null, 2) + "\n");
  passport.anchor = result;
  writeFileSync(passportPath, JSON.stringify(passport, null, 2) + "\n");
  if (existsSync(runPath)) {
    const run = JSON.parse(readFileSync(runPath, "utf8"));
    run.anchor = result;
    writeFileSync(runPath, JSON.stringify(run, null, 2) + "\n");
  }

  console.log(`mode: ${result.mode}`);
  console.log(`tx: ${result.txHash ?? "(none, simulated)"}`);
  console.log(`explorer: ${result.explorerUrl ?? "(none, simulated)"}`);
  console.log(`verified on chain: ${result.verifiedOnChain ? "yes" : "no"}`);
  console.log(`wrote ${anchorPath}, updated ${passportPath}${existsSync(runPath) ? ` and ${runPath}` : ""}`);
  if (result.mode === "REAL" && !result.verifiedOnChain) {
    console.error("REAL anchor was not verified on chain: do not report it as anchored.");
    process.exit(3);
  }
}

main().then(() => process.exit(0), (e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
