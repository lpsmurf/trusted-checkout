/**
 * npm run demo:payroll : mandated payouts, the same trust layer in the other direction.
 * The registered employer agent pays verified recipients under a payout mandate; blocked
 * recipients are held with a reason; transfers are audited; a Payout Passport is written.
 * Real mode: REGISTRY_MODE=real PAYOUT_MODE=real PAYOUT_WALLET=./owner.export ANCHOR_MODE=real ANCHOR_WALLET=./owner.export
 */
import { mkdirSync, rmSync, writeFileSync, cpSync } from "node:fs";
import { loadConfig } from "@trusted-checkout/shared";
import { HostedBadgeChecker } from "@trusted-checkout/registry";
import { AuditChain, writeJsonl, verifyChain } from "@trusted-checkout/audit-passport";
import { makeAnchorFromEnv } from "@trusted-checkout/settlement";
import { formatMoney } from "@trusted-checkout/policy-engine";
import {
  validatePayoutMandate, planPayouts, executePayouts, buildPayoutPassport, makePayoutAdapterFromEnv,
  SimulatedRecipientVerifier, loadJson, type PayoutRecipient
} from "@trusted-checkout/payroll";

const env = process.env;
const now = new Date();
const fm = (n: number) => formatMoney(n, 6, "CCD");
const c = { g: "\x1b[32m", r: "\x1b[31m", y: "\x1b[33m", b: "\x1b[1m", d: "\x1b[2m", x: "\x1b[0m" };

const raw = loadJson<any>("data/payout-mandate.json");
const mandate = { ...raw, issuedAt: new Date(now.getTime() - 60_000).toISOString(), expiresAt: new Date(now.getTime() + 24 * 3600_000).toISOString() };
const mv = validatePayoutMandate(mandate);
if (!mv.ok) { console.error(mv.errors); process.exit(1); }

const recipients: PayoutRecipient[] = loadJson<any>("data/payout-recipients.json").recipients.map((r: any) => ({
  ...r, proof: { fixture: { verified: r.proof.fixture.verified, statement: r.proof.fixture.statement, expiresAt: new Date(now.getTime() + r.proof.fixture.expiresInHours * 3600_000).toISOString() } }
}));

// Employer agent: the badge registered on the testnet Agent Registry.
const badge = env.AGENT_BADGE ?? "JyP9Twictrjsu9cE8DdaH";
let employerVerification: { verified: boolean; mode: "REAL" | "SIMULATED"; source: string };
if ((env.REGISTRY_MODE ?? "").toLowerCase() === "real") {
  const cfg = loadConfig(env);
  const ref = await new HostedBadgeChecker(cfg.registryApi, "testnet", cfg.trustedRegistry).check(badge).catch((e) => ({ valid: false, issues: [String(e)] } as any));
  employerVerification = { verified: !!ref.valid, mode: "REAL", source: `hosted check-badge ${badge}: ${ref.valid ? "badge_valid" : (ref.issues ?? []).join("; ")}` };
} else employerVerification = { verified: true, mode: "SIMULATED", source: `offline: live check skipped (REGISTRY_MODE=real); badge ${badge} registered on testnet in tx 04076fc3a85b…` };

const outDir = "data/runs/payroll";
rmSync(outDir, { recursive: true, force: true });
mkdirSync(outDir, { recursive: true });
const audit = new AuditChain({ filePath: `${outDir}/events.jsonl` });
const batchKey = now.toISOString().replace(/[-:.TZ]/g, "").slice(0, 14);
audit.append(`payout-${batchKey}`, "payout.mandate_loaded", { mandateId: mandate.id, employerAgentId: mandate.employerAgentId, maxPerRecipient: mandate.maxPerRecipient, batchCap: mandate.batchCap, requiredStatement: mandate.requiredStatement, employerVerified: employerVerification.verified, employerVerificationMode: employerVerification.mode });

const plan = await planPayouts({ mandate: mv.mandate, employerVerified: employerVerification.verified, recipients, verifier: new SimulatedRecipientVerifier(), now, audit, batchKey, humanApproved: env.HUMAN_APPROVE === "yes" });
const { adapter, why } = makePayoutAdapterFromEnv(env);
const transfers = plan.held ? [] : await executePayouts({ batchId: plan.batchId, decisions: plan.decisions, adapter, audit });

const v = verifyChain(audit.events());
if (!v.ok) throw new Error("chain broken");
let anchor = null;
const anchorReal = (env.ANCHOR_MODE ?? "").toLowerCase() === "real";
if (anchorReal) anchor = await makeAnchorFromEnv(env).anchor.anchor(v.head, plan.batchId);
const passport = buildPayoutPassport({ batchId: plan.batchId, planHash: plan.planHash, mandate: mv.mandate, employerVerification, decisions: plan.decisions, transfers, events: audit.events(), anchor, generatedAt: new Date().toISOString() });
writeJsonl(`${outDir}/events.jsonl`, audit.events());
writeFileSync(`${outDir}/payout-passport.json`, JSON.stringify(passport, null, 2) + "\n");

console.log(`\n${c.b}Trusted Checkout · mandated payouts${c.x}  ${c.d}${plan.batchId}${c.x}\n`);
console.log(`Payout mandate: max ${fm(mandate.maxPerRecipient)} per recipient, batch cap ${fm(mandate.batchCap)}, recipients must prove ${mandate.requiredStatement}.`);
console.log(`Employer agent ${badge}: ${employerVerification.verified ? "verified" : "NOT verified"} [${employerVerification.mode}]`);
for (const d of plan.decisions) {
  const t = transfers.find((x) => x.employeeRef === d.employeeRef);
  const pay = t ? (t.ok ? ` → paid [${t.mode}] ${t.txHash ?? t.reference}${t.txHash ? ` (verified on chain: ${t.verifiedOnChain ? "yes" : "no"})` : ""}` : ` → transfer failed: ${t.error}`) : "";
  console.log(`${d.allowed ? c.g + "  ✓" : c.r + "  ✗"} ${d.employeeRef} ${fm(d.amount).padStart(10)}  ${d.code}${d.allowed ? "" : ": " + d.reason}${pay}${c.x}`);
}
if (plan.held) console.log(`${c.y}Batch held: ${plan.heldReason}${c.x}`);
console.log(`\nPayouts [${adapter.mode}]: ${why}`);
console.log(`Paid ${fm(passport.totals.paid)} to ${passport.recipients.filter((r) => r.paid).length} recipient(s); ${passport.totals.blocked} blocked with reasons.`);
console.log(`Audit chain verified: ${v.count} events, head ${v.head.slice(0, 16)}…${anchor ? `; anchored [${anchor.mode}] ${anchor.txHash ?? ""} verified on chain: ${anchor.verifiedOnChain ? "yes" : "no"}` : " (not anchored; ANCHOR_MODE=real)"}`);
console.log(`Payout Passport: ${outDir}/payout-passport.json`);
cpSync(`${outDir}/payout-passport.json`, `${outDir}/passport-latest.json`);
process.exit(0);
