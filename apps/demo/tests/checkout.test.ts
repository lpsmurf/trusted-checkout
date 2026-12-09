import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import type { AgentCard, SellerVerifier } from "@trusted-checkout/shared";
import { hashCanonical } from "@trusted-checkout/shared";
import { demoMandate } from "@trusted-checkout/mandates";
import { createDemoSellers, LocalRegistryVerifier, demoRegistryEntries } from "@trusted-checkout/trust-router";
import { SimulatedSettlement, SimulatedAnchor, type SettlementAdapter } from "@trusted-checkout/settlement";
import { AuditChain, verifyChain, validatePassport, tamperCopy } from "@trusted-checkout/audit-passport";
import { runCheckout, summarySteps, principalIntegration, type PrincipalCheck } from "../src/checkout.js";

const T0 = new Date("2026-12-09T12:00:00.000Z");
const clock = () => T0;
const card = JSON.parse(readFileSync(new URL("../../../data/buyer-agent-card.json", import.meta.url), "utf8")) as AgentCard;
const buyerVerifier = (verified = true): SellerVerifier => ({
  mode: "SIMULATED",
  async verify(s) { return { sellerAgentId: s.agentId, verified, mode: "SIMULATED", source: "test", issues: [], cardHash: hashCanonical(s.card) }; }
});

async function run(opts: { sellers?: string[]; spentBefore?: number; buyerOk?: boolean; seen?: string[]; purchaseId?: string; atlas?: { amount?: number; confirmAmount?: number }; sellerVerifier?: SellerVerifier; settlement?: SettlementAdapter; principalCheck?: PrincipalCheck | null } = {}) {
  const all = createDemoSellers(opts.atlas ? { atlasQuoteOverride: opts.atlas } : undefined);
  const sellers = opts.sellers ? all.filter((s) => opts.sellers!.includes(s.agentId)) : all;
  const audit = new AuditChain({ clock });
  return runCheckout({
    scenario: "test", purchaseId: opts.purchaseId ?? "pur-test-1", mandate: demoMandate(new Date(T0.getTime() - 60_000)),
    buyer: { agentId: "buyer", badge: "JyP9Twictrjsu9cE8DdaH", card, verifier: buyerVerifier(opts.buyerOk ?? true) },
    sellers, sellerVerifier: opts.sellerVerifier ?? new LocalRegistryVerifier(demoRegistryEntries()), settlement: opts.settlement ?? new SimulatedSettlement(), settlementWhy: "test",
    anchor: new SimulatedAnchor(), anchorWhy: "test", spentBefore: opts.spentBefore ?? 0, seenKeys: new Set(opts.seen ?? []),
    audit, clock, want: "eSIM", category: "esim", principalCheck: opts.principalCheck ?? null
  });
}

describe("checkout end to end (simulated rails)", () => {
  it("blocks CheapSIM, reroutes around DriftMobile, pays Atlas, and proves it", async () => {
    const { run: r, log } = await run();
    const byName = Object.fromEntries(r.route.considered.map((p) => [p.sellerName, p]));
    expect(byName["CheapSIM"].decision.code).toBe("SELLER_NOT_VERIFIED");
    expect(byName["DriftMobile"].decision.code).toBe("QUOTE_INCREASED");
    expect(r.route.selected?.sellerName).toBe("Atlas eSIM");
    expect(r.purchase.state).toBe("completed");
    expect(r.settlement?.ok).toBe(true);
    expect(r.settlement?.mode).toBe("SIMULATED");
    expect(r.chain.ok).toBe(true);
    expect(validatePassport(r.passport).ok).toBe(true);
    expect(r.passport.eventChainHead).toBe(r.chain.head);
    expect(r.remainingAfter).toBe(42_000_000);
    expect(log.join("\n")).toMatch(/Atlas eSIM selected/);
  });

  it("labels seller verification by the checks that ran, not by the verifier's primary mode", async () => {
    // A composite verifier reports REAL even when every badgeless demo seller fell back to the local fixture.
    const local = new LocalRegistryVerifier(demoRegistryEntries());
    const composite: SellerVerifier = { mode: "REAL", verify: (s) => local.verify(s) };
    const { run: r } = await run({ sellerVerifier: composite });
    expect(r.integrations.find((x) => x.name === "Seller verification")?.mode).toBe("SIMULATED");
  });

  it("summary marks a failed payment as failed, never as Paid", async () => {
    const failing = { mode: "REAL" as const, async pay(c: any) { return { ok: false, mode: "REAL" as const, error: "CHALLENGE_MISMATCH", txHash: null, explorerUrl: null, verifiedOnChain: false, challengeHash: c.challengeHash, amount: { amount: c.amount, asset: c.asset, decimals: c.decimals }, payTo: c.payTo } as any; } };
    const { run: r } = await run({ settlement: failing });
    expect(r.purchase.state).toBe("payment_failed");
    const steps = Object.fromEntries(summarySteps(r).map((s) => [s.name, s.status]));
    expect(steps).toMatchObject({ Verified: "done", Blocked: "done", Rerouted: "done", Paid: "failed", Proven: "done" });
  });

  const realPay = (over: Record<string, unknown> = {}) => ({ mode: "REAL" as const, async pay(c: any) {
    return { ok: true, mode: "REAL" as const, purchaseId: c.purchaseId, txHash: "b".repeat(64), explorerUrl: "https://ccdexplorer.io/testnet/transaction/" + "b".repeat(64), verifiedOnChain: true, amount: { amount: c.amount, asset: c.asset, decimals: c.decimals }, payTo: c.payTo, providerReceipt: "TESTNET-ESIM-1234ABCD", ...over } as any;
  } });
  const integ = (r: any, name: string) => r.integrations.find((x: any) => x.name.startsWith(name));

  it("a failed REAL payment is labelled unconfirmed, and the principal is not REAL", async () => {
    const failing = { mode: "REAL" as const, async pay(c: any) { return { ok: false, mode: "REAL", error: "CHALLENGE_MISMATCH", txHash: null, explorerUrl: null, verifiedOnChain: false, purchaseId: c.purchaseId, amount: { amount: c.amount, asset: c.asset, decimals: c.decimals }, payTo: c.payTo } as any; } };
    const { run: r } = await run({ settlement: failing, principalCheck: { valid: true, source: "test" } });
    expect(integ(r, "x402 settlement")).toMatchObject({ mode: "REAL", verified: false });
    expect(integ(r, "Principal")).toMatchObject({ mode: "SIMULATED" });
  });

  it("principal is REAL only with a verified REAL payment and a valid live store grant", async () => {
    const withGrant = await run({ settlement: realPay(), principalCheck: { valid: true, expiresAt: "2026-12-10T00:00:00Z", source: "test" } });
    expect(integ(withGrant.run, "Principal")).toMatchObject({ mode: "REAL", verified: true });
    expect(integ(withGrant.run, "x402 settlement")).toMatchObject({ mode: "REAL", verified: true });
    const noGrant = await run({ settlement: realPay(), principalCheck: { valid: false, source: "test" }, purchaseId: "pur-test-2" });
    expect(integ(noGrant.run, "Principal").mode).toBe("SIMULATED");
  });

  it("after a REAL payment with no store receipt, delivery fails instead of inventing a code", async () => {
    const { run: r } = await run({ settlement: realPay({ providerReceipt: null }) });
    expect(r.delivery).toMatchObject({ ok: false, mode: "REAL" });
    expect(r.purchase.state).not.toBe("completed");
  });

  it("summary skips Paid when nothing was paid", async () => {
    const { run: r } = await run({ buyerOk: false });
    const steps = Object.fromEntries(summarySteps(r).map((s) => [s.name, s.status]));
    expect(steps.Verified).toBe("failed");
    expect(steps.Paid).toBe("skipped");
  });

  it("never writes the delivery secret into events or the run file", async () => {
    const { run: r, secret } = await run();
    expect(secret).toMatch(/^SIM-ESIM-/);
    expect(JSON.stringify(r)).not.toContain(secret!);
  });

  it("over budget: everything refused, nothing paid", async () => {
    const { run: r } = await run({ spentBefore: 45_000_000 });
    expect(r.route.selected).toBeNull();
    expect(r.purchase.state).toBe("blocked");
    expect(r.settlement).toBeNull();
  });

  it("unverified buyer agent is blocked even with a good seller", async () => {
    const { run: r } = await run({ buyerOk: false });
    expect(r.purchase.state).toBe("blocked");
    expect(r.settlement).toBeNull();
  });

  it("replayed purchase is refused as DUPLICATE_REQUEST", async () => {
    const { run: r } = await run({ seen: ["pur-test-1"] });
    expect(r.route.selected).toBeNull();
    expect(r.route.considered.every((p) => p.decision.code === "DUPLICATE_REQUEST")).toBe(true);
  });

  it("price above the approval threshold escalates and is blocked without a human", async () => {
    const { run: r } = await run({ sellers: ["seller:atlas-esim"], atlas: { amount: 16_000_000, confirmAmount: 16_000_000 } });
    expect(r.purchase.approval.required).toBe(true);
    expect(r.purchase.state).toBe("blocked");
  });

  const bigAtlas = { sellers: ["seller:atlas-esim"], atlas: { amount: 16_000_000, confirmAmount: 16_000_000 } };

  it("a human-approved purchase above the threshold is recorded as approved by the human, not the policy", async () => {
    const all = createDemoSellers({ atlasQuoteOverride: bigAtlas.atlas });
    const audit = new AuditChain({ clock });
    const { run: r } = await runCheckout({
      scenario: "test", purchaseId: "pur-human", mandate: demoMandate(new Date(T0.getTime() - 60_000)),
      buyer: { agentId: "buyer", badge: "JyP9Twictrjsu9cE8DdaH", card, verifier: buyerVerifier(true) },
      sellers: all.filter((x) => x.agentId === "seller:atlas-esim"), sellerVerifier: new LocalRegistryVerifier(demoRegistryEntries()),
      settlement: new SimulatedSettlement(), settlementWhy: "test", anchor: new SimulatedAnchor(), anchorWhy: "test",
      spentBefore: 0, humanApproved: true, audit, clock, want: "eSIM", category: "esim"
    });
    expect(r.purchase.approval).toEqual({ required: true, approvedBy: "human" });
    const approved = r.events.find((e) => e.type === "state.approved")!;
    expect(approved.payload).toMatchObject({ approvedBy: "human", humanApproved: true });
    expect(r.events.find((e) => e.type === "policy.allowed")!.payload).toMatchObject({ humanApprovalRequired: true, humanApproved: true });
  });

  it("a purchase under the threshold stays approved by the policy", async () => {
    const { run: r } = await run();
    expect(r.purchase.approval).toEqual({ required: false, approvedBy: "policy" });
  });

  it("a failed buyer-registry check or a self-declared REAL principal is never an unqualified REAL label", async () => {
    const realBuyer: SellerVerifier = { mode: "REAL", async verify(s) { return { sellerAgentId: s.agentId, verified: false, mode: "REAL", source: "registry", issues: ["no badge"], cardHash: hashCanonical(s.card) }; } };
    const all = createDemoSellers();
    const { run: r } = await runCheckout({
      scenario: "test", purchaseId: "pur-badbuyer", mandate: demoMandate(new Date(T0.getTime() - 60_000)),
      buyer: { agentId: "buyer", badge: "x", card, verifier: realBuyer }, sellers: all,
      sellerVerifier: new LocalRegistryVerifier(demoRegistryEntries()), settlement: new SimulatedSettlement(), settlementWhy: "test",
      anchor: null, anchorWhy: "test", spentBefore: 0, audit: new AuditChain({ clock }), clock, want: "eSIM", category: "esim"
    });
    expect(integ(r, "Agent Registry")).toMatchObject({ mode: "REAL", verified: false });
    const m = demoMandate(T0);
    const selfReal = { ...m, principalVerification: { ...m.principalVerification, mode: "REAL" as const } };
    expect(principalIntegration(selfReal, null, null)).toMatchObject({ mode: "REAL", verified: false });
    expect(principalIntegration(selfReal, null, { valid: false, source: "t" })).toMatchObject({ mode: "REAL", verified: false });
  });

  it("is deterministic with a fixed clock", async () => {
    const a = await run(); const b = await run();
    expect(a.run.chain.head).toBe(b.run.chain.head);
    expect(a.run.passport).toEqual(b.run.passport);
  });

  it("tampering with the run's events is detected", async () => {
    const { run: r } = await run();
    const forged = tamperCopy(r.events, 1, (e) => { (e.payload as any).note = "edited"; });
    expect(verifyChain(r.events).ok).toBe(true);
    expect(verifyChain(forged).ok).toBe(false);
  });
});
