/**
 * npm run audit:verify  [-- data/runs/<name>]   verify the hash chain and the passport
 * npm run audit:tamper-test                      prove that editing an old event is detected
 */
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { readJsonl, verifyChain, tamperCopy, validatePassport } from "@trusted-checkout/audit-passport";

const dir = process.argv.slice(2).find((a) => !a.startsWith("--")) ?? "data/runs/latest";
const events = readJsonl(join(dir, "events.jsonl"));
const tamper = process.argv.includes("--tamper");

if (!tamper) {
  const v = verifyChain(events);
  if (!v.ok) { console.log(`✗ chain BROKEN at event #${v.index} (${v.eventId}): ${v.reason}`); process.exit(2); }
  if (v.count === 0) { console.log("✗ no events: nothing to verify"); process.exit(2); }
  console.log(`✓ audit chain verified: ${v.count} events, head ${v.head}`);
  const pp = join(dir, "passport.json");
  if (!existsSync(pp)) { console.log(`✗ ${pp} missing: every run must have a passport`); process.exit(2); }
  {
    const p = JSON.parse(readFileSync(pp, "utf8"));
    const s = validatePassport(p);
    if (!s.ok) { console.log("✗ passport schema:", s.errors); process.exit(2); }
    if (p.eventChainHead !== v.head || p.eventCount !== v.count) { console.log(`✗ passport head/count (${p.eventChainHead}, ${p.eventCount}) does not match the chain`); process.exit(2); }
    console.log(`✓ Accountability Passport ${p.purchaseId}: schema ok, head matches the chain`);
    if (p.anchor) {
      if (p.anchor.chainHead !== v.head) { console.log(`✗ anchor commits to ${p.anchor.chainHead}, not to this chain's head`); process.exit(2); }
      if (p.anchor.mode === "REAL" && p.anchor.txHash && process.argv.includes("--online")) {
        // Read the anchor back now instead of trusting the stored flag.
        const { grpcClient, readAnchor } = await import("@trusted-checkout/settlement");
        const r = await readAnchor(grpcClient(process.env.CONCORDIUM_NODE_URL) as any, p.anchor.txHash, v.head);
        if (!r.verified) { console.log(`✗ anchor ${p.anchor.txHash} does not hold this head on chain: ${r.reason}`); process.exit(2); }
        console.log(`✓ anchor [REAL] ${p.anchor.txHash} read back from chain now: holds this head`);
      } else {
        if (p.anchor.mode === "REAL" && !p.anchor.verifiedOnChain) { console.log(`✗ anchor [REAL] ${p.anchor.txHash ?? "(no tx)"} was never verified on chain`); process.exit(2); }
        console.log(`  anchor [${p.anchor.mode}] ${p.anchor.txHash ?? "(no tx)"} verified on chain at anchoring time: ${p.anchor.verifiedOnChain ? "yes" : "no"} (add --online to read it back now)`);
      }
    }
  }
  process.exit(0);
}

// Tamper test: change the amount in the oldest event that has one, without rehashing.
const ok = verifyChain(events);
console.log(`original chain: ${ok.ok ? "verifies" : "BROKEN"} (${events.length} events)`);
const idx = Math.max(0, events.findIndex((e) => "amount" in e.payload || "maxPerPurchase" in e.payload));
const field = "amount" in events[idx].payload ? "amount" : "maxPerPurchase";
const forged = tamperCopy(events, idx, (e) => { (e.payload as any)[field] = 999_000_000; });
const v = verifyChain(forged);
console.log(`forged copy: changed ${field} in event #${idx} (${events[idx].type}) to 999 CCD`);
if (v.ok) { console.log("✗ tampering NOT detected"); process.exit(1); }
console.log(`✓ tampering detected at event #${v.index} (${v.eventId}): ${v.reason}`);
process.exit(0);
