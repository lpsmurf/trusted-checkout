/**
 * npm run demo [-- --scenario=full|happy|unverified|quote-drift|over-budget]
 * Writes data/runs/<scenario>/{events.jsonl,passport.json,run.json} and copies to data/runs/latest/.
 * An offline run never replaces a committed REAL run: it writes <scenario>-offline/ and latest-offline/ instead.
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
import { makeSettlementFromEnv, makeAnchorFromEnv, ledgerSpent, ledgerKeys } from "@trusted-checkout/settlement";
import { AuditChain, writeJsonl } from "@trusted-checkout/audit-passport";
import { runCheckout, summarySteps } from "./checkout.js";
import { mandateForRun, realMandateProblem } from "./mandate-window.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../../..");
const arg = (k: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
const scenario = (arg("scenario") ?? process.env.SCENARIO ?? "full") as "full" | "happy" | "unverified" | "quote-drift" | "over-budget";
const SCENARIOS = ["full", "happy", "unverified", "quote-drift", "over-budget"];
if (!SCENARIOS.includes(scenario)) { console.error(`unknown scenario ${scenario}; use one of ${SCENARIOS.join(", ")}`); process.exit(1); }

const env = process.env;
const clock = () => new Date();
const cfg = loadConfig(env);

const { adapter: settlement, why: settlementWhy } = makeSettlementFromEnv(env);

// Mandate: data/mandate.json (validated). SIMULATED runs refresh its dates so the demo works any
// day; REAL runs use it as stored, so an expired mandate cannot pay again.
const raw = JSON.parse(readFileSync(join(ROOT, "data/mandate.json"), "utf8"));
const start = new Date();
const { mandate } = mandateForRun(raw, settlement.mode, start);
const mv = validateMandate(mandate);
if (!mv.ok) { console.error("data/mandate.json invalid:", mv.errors); process.exit(1); }
if (settlement.mode === "REAL") {
  const problem = realMandateProblem(mv.mandate, start);
  if (problem) { console.error(problem); process.exit(1); }
}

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

const { anchor, why: anchorWhy } = makeAnchorFromEnv(env);
const doAnchor = (env.ANCHOR_MODE ?? "").toLowerCase() === "real";

// The committed REAL testnet run (data/runs/full and latest) is the submission's evidence: an offline
// run never replaces a run that holds a REAL x402 payment. It goes to <name>-offline/ instead.
const holdsRealPayment = (dir: string): boolean => {
  try {
    const r = JSON.parse(readFileSync(join(dir, "run.json"), "utf8"));
    return (r.integrations ?? []).some((i: { name?: string; mode?: string }) => /x402 settlement/i.test(i.name ?? "") && i.mode === "REAL");
  } catch { return false; }
};
const runDirFor = (name: string) => {
  const dir = join(ROOT, "data/runs", name);
  return settlement.mode !== "REAL" && holdsRealPayment(dir) ? { dir: `${dir}-offline`, name: `${name}-offline`, kept: true } : { dir, name, kept: false };
};
const target = runDirFor(scenario);
const latestTarget = runDirFor("latest");
const outDir = target.dir;
rmSync(outDir, { recursive: true, force: true });
mkdirSync(outDir, { recursive: true });
const audit = new AuditChain({ clock, filePath: join(outDir, "events.jsonl") });
const purchaseId = `pur-${scenario}-${start.toISOString().replace(/[-:.TZ]/g, "").slice(0, 14)}`;

// Budget and replay state persist across runs. REAL payments recorded in the ledger during the
// mandate's window count against its total budget; SIMULATED runs start from 0 so the offline demo
// is repeatable. SPENT_BEFORE overrides, and the over-budget scenario fixes it at 45 CCD.
const ledgerPath = join(ROOT, "data/settlement-ledger.json");
const windowStart = new Date(start.getTime() - 24 * 3600_000);
const spentFromLedger = settlement.mode === "REAL"
  ? ledgerSpent(ledgerPath, { mode: "REAL", asset: mv.mandate.asset, since: windowStart })
  : 0;
const spentBefore = scenario === "over-budget" ? 45_000_000 : env.SPENT_BEFORE !== undefined ? Number(env.SPENT_BEFORE) : spentFromLedger;

// When paying the live store, read its identity grant for the badge so the principal label rests on a live check.
let principalCheck: import("./checkout.js").PrincipalCheck | null = null;
if (settlement.mode === "REAL" && env.STORE_URL) {
  const src = `${env.STORE_URL.replace(/\/$/, "")}/grants/${encodeURIComponent(buyerBadge)}`;
  try {
    const g: any = await (await fetch(src)).json();
    principalCheck = { valid: g?.valid === true, expiresAt: g?.expiresAt ?? null, statement: g?.statement ?? null, agentWallet: g?.agentWallet ?? null, source: src };
  } catch (e) {
    principalCheck = { valid: false, source: `${src} (unreachable: ${(e as Error).message})` };
  }
}

const { run, secret, log } = await runCheckout({
  scenario, purchaseId, mandate: mv.mandate, buyer: { agentId: mv.mandate.buyerAgentId, badge: buyerBadge, card: buyerCard, verifier: buyerVerifier },
  sellers: pick, sellerVerifier, settlement, settlementWhy, anchor: doAnchor ? anchor : null, anchorWhy: doAnchor ? anchorWhy : "not anchored in this run (npm run audit:anchor, ANCHOR_MODE=real)",
  spentBefore, seenKeys: ledgerKeys(ledgerPath),
  humanApproved: env.HUMAN_APPROVE === "yes", audit, clock, ledgerPath,
  want: "Europe eSIM 5 GB", category: "esim", principalCheck
});

writeJsonl(join(outDir, "events.jsonl"), audit.events());
writeFileSync(join(outDir, "passport.json"), JSON.stringify(run.passport, null, 2) + "\n");
writeFileSync(join(outDir, "run.json"), JSON.stringify(run, null, 2) + "\n");
if (secret) writeFileSync(join(outDir, "delivery-secret.local.txt"), secret + "\n"); // gitignored
const latest = latestTarget.dir;
rmSync(latest, { recursive: true, force: true });
cpSync(outDir, latest, { recursive: true });

const c = { g: "\x1b[32m", r: "\x1b[31m", y: "\x1b[33m", b: "\x1b[1m", d: "\x1b[2m", x: "\x1b[0m" };
console.log(`\n${c.b}Trusted Checkout · scenario ${scenario}${c.x}  ${c.d}${purchaseId}${c.x}\n`);
for (const l of log) console.log(l.startsWith("  ✗") ? c.r + l + c.x : l.startsWith("  ✓") ? c.g + l + c.x : l);
console.log("\n" + summarySteps(run).map((s) => (s.status === "done" ? `${c.g}✓ ${s.name}` : s.status === "failed" ? `${c.r}✗ ${s.name}` : `${c.d}– ${s.name}`) + c.x).join("  "));
console.log(`\nIntegrations:`);
for (const it of run.integrations) {
  const unconfirmed = it.mode === "REAL" && it.verified === false;
  const label = unconfirmed ? "REAL (unconfirmed)" : it.mode;
  console.log(`  ${it.mode === "REAL" && !unconfirmed ? c.g : c.y}${label.padEnd(9)}${c.x} ${it.name}: ${it.evidence}${it.link ? " " + it.link : ""}`);
}
console.log(`\nFinal state: ${run.purchase.state}. Files: data/runs/${target.name}/ (also data/runs/${latestTarget.name}/). Dashboard: npm run dashboard`);
if (target.kept || latestTarget.kept) console.log(`${c.y}Kept the committed REAL testnet run in data/runs/${target.kept ? scenario : "latest"}/; this offline run is in data/runs/${target.name}/. View it at http://localhost:4000/?run=/runs/${latestTarget.name}/run.json${c.x}`);
if (existsSync(join(outDir, "delivery-secret.local.txt"))) console.log(`${c.d}Delivery code kept locally in data/runs/${target.name}/delivery-secret.local.txt (gitignored, never in the audit log).${c.x}`);
process.exit(0);
