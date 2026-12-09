/**
 * npm run demo [-- --scenario=full|happy|unverified|quote-drift|over-budget]
 * Writes data/runs/<scenario>/{events.jsonl,passport.json,run.json} and copies to data/runs/latest/.
 * Real mode (on a machine with testnet keys): REGISTRY_MODE=real SETTLEMENT_MODE=real ANCHOR_MODE=real + env, see README.
 */
import { mkdirSync, readFileSync, writeFileSync, rmSync, cpSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import type { AgentCard, SellerVerification, SellerVerifier } from "@trusted-checkout/shared";
import { loadConfig, hashCanonical } from "@trusted-checkout/shared";
import { validateMandate } from "@trusted-checkout/mandates";
import { createDemoSellers, LocalRegistryVerifier, CompositeVerifier, demoRegistryEntries, SELLER_IDS } from "@trusted-checkout/trust-router";
import { HostedBadgeChecker, HostedRegistryVerifier } from "@trusted-checkout/registry";
import { makeSettlementFromEnv, makeAnchorFromEnv } from "@trusted-checkout/settlement";
import { AuditChain, writeJsonl } from "@trusted-checkout/audit-passport";
import { runCheckout } from "./checkout.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../../..");
const arg = (k: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
const scenario = (arg("scenario") ?? process.env.SCENARIO ?? "full") as "full" | "happy" | "unverified" | "quote-drift" | "over-budget";
const SCENARIOS = ["full", "happy", "unverified", "quote-drift", "over-budget"];
if (!SCENARIOS.includes(scenario)) { console.error(`unknown scenario ${scenario}; use one of ${SCENARIOS.join(", ")}`); process.exit(1); }

const env = process.env;
const clock = () => new Date();
const cfg = loadConfig(env);

// Mandate: data/mandate.json (validated), dates refreshed so the demo works any day.
const raw = JSON.parse(readFileSync(join(ROOT, "data/mandate.json"), "utf8"));
const start = new Date();
const mandate = { ...raw, issuedAt: new Date(start.getTime() - 60_000).toISOString(), expiresAt: new Date(start.getTime() + 24 * 3600_000).toISOString() };
const mv = validateMandate(mandate);
if (!mv.ok) { console.error("data/mandate.json invalid:", mv.errors); process.exit(1); }

// Buyer: the agent registered on the testnet Agent Registry in v1.
const buyerCard = JSON.parse(readFileSync(join(ROOT, "data/buyer-agent-card.json"), "utf8")) as AgentCard;
const buyerBadge = env.AGENT_BADGE ?? "JyP9Twictrjsu9cE8DdaH";
const registryReal = (env.REGISTRY_MODE ?? "").toLowerCase() === "real";
const hosted = new HostedRegistryVerifier(new HostedBadgeChecker(cfg.registryApi, "testnet", cfg.trustedRegistry), { trustedRegistry: cfg.trustedRegistry });
const offlineBuyer: SellerVerifier = {
  mode: "SIMULATED",
  async verify(s): Promise<SellerVerification> {
    return {
      sellerAgentId: s.agentId, verified: true, mode: "SIMULATED", badge: s.badge ?? null, registry: `ccd:4221332d34e1694168c2a0c0b3fd0f27/${cfg.trustedRegistry}`, cardHash: hashCanonical(s.card),
      source: "offline run: live check skipped (set REGISTRY_MODE=real). Badge registered on testnet in tx 04076fc3a85b…", issues: []
    };
  }
};
const buyerVerifier = registryReal ? hosted : offlineBuyer;

// Sellers: three demo seller agents; verification through the registry interface (never by name).
const all = createDemoSellers();
const pick = {
  full: all,
  happy: all.filter((s) => s.agentId === SELLER_IDS.atlas),
  unverified: all.filter((s) => s.agentId === SELLER_IDS.cheapsim),
  "quote-drift": all.filter((s) => s.agentId !== SELLER_IDS.cheapsim),
  "over-budget": all
}[scenario];
const local = new LocalRegistryVerifier(demoRegistryEntries());
const sellerVerifier = registryReal ? new CompositeVerifier(hosted, local) : local;

const { adapter: settlement, why: settlementWhy } = makeSettlementFromEnv(env);
const { anchor, why: anchorWhy } = makeAnchorFromEnv(env);
const doAnchor = (env.ANCHOR_MODE ?? "").toLowerCase() === "real";

const outDir = join(ROOT, "data/runs", scenario);
rmSync(outDir, { recursive: true, force: true });
mkdirSync(outDir, { recursive: true });
const audit = new AuditChain({ clock, filePath: join(outDir, "events.jsonl") });
const purchaseId = `pur-${scenario}-${start.toISOString().replace(/[-:.TZ]/g, "").slice(0, 14)}`;

const { run, secret, log } = await runCheckout({
  scenario, purchaseId, mandate: mv.mandate, buyer: { agentId: mv.mandate.buyerAgentId, badge: buyerBadge, card: buyerCard, verifier: buyerVerifier },
  sellers: pick, sellerVerifier, settlement, settlementWhy, anchor: doAnchor ? anchor : null, anchorWhy: doAnchor ? anchorWhy : "not anchored in this run (npm run audit:anchor, ANCHOR_MODE=real)",
  spentBefore: scenario === "over-budget" ? 45_000_000 : Number(env.SPENT_BEFORE ?? 0),
  humanApproved: env.HUMAN_APPROVE === "yes", audit, clock, ledgerPath: join(ROOT, "data/settlement-ledger.json"),
  want: "Europe eSIM 5 GB", category: "esim"
});

writeJsonl(join(outDir, "events.jsonl"), audit.events());
writeFileSync(join(outDir, "passport.json"), JSON.stringify(run.passport, null, 2) + "\n");
writeFileSync(join(outDir, "run.json"), JSON.stringify(run, null, 2) + "\n");
if (secret) writeFileSync(join(outDir, "delivery-secret.local.txt"), secret + "\n"); // gitignored
const latest = join(ROOT, "data/runs/latest");
rmSync(latest, { recursive: true, force: true });
cpSync(outDir, latest, { recursive: true });

const c = { g: "\x1b[32m", r: "\x1b[31m", y: "\x1b[33m", b: "\x1b[1m", d: "\x1b[2m", x: "\x1b[0m" };
console.log(`\n${c.b}Trusted Checkout · scenario ${scenario}${c.x}  ${c.d}${purchaseId}${c.x}\n`);
for (const l of log) console.log(l.startsWith("  ✗") ? c.r + l + c.x : l.startsWith("  ✓") ? c.g + l + c.x : l);
const steps = {
  Verified: run.buyer.verification.verified,
  Blocked: run.route.considered.some((p) => p.rejected),
  Rerouted: run.route.considered.some((p) => p.decision.code === "QUOTE_INCREASED") && !!run.route.selected,
  Paid: !!run.settlement?.ok,
  Proven: run.chain.ok
};
console.log("\n" + Object.entries(steps).map(([k, v]) => (v ? c.g + k + "." : c.d + k + ".") + c.x).join(" "));
console.log(`\nIntegrations:`);
for (const it of run.integrations) console.log(`  ${it.mode === "REAL" ? c.g : c.y}${it.mode.padEnd(9)}${c.x} ${it.name}: ${it.evidence}${it.link ? " " + it.link : ""}`);
console.log(`\nFinal state: ${run.purchase.state}. Files: data/runs/${scenario}/ (also data/runs/latest/). Dashboard: npm run dashboard`);
if (existsSync(join(outDir, "delivery-secret.local.txt"))) console.log(`${c.d}Delivery code kept locally in data/runs/${scenario}/delivery-secret.local.txt (gitignored, never in the audit log).${c.x}`);
process.exit(0);
