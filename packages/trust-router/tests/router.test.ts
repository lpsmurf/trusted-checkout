import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { hashCanonical, sha256 } from "@trusted-checkout/shared";
import type { AgentRef, AuditEvent, AuditSink, PurchaseRequest, SellerAgent, SellerVerifier } from "@trusted-checkout/shared";
import { demoMandate } from "../../mandates/src/index.js";
import { PolicyFirewall, evaluate } from "../../policy-engine/src/index.js";
import { HostedRegistryVerifier, serialiseCard } from "../../registry/src/index.js";
import {
  route, createDemoSellers, demoRegistryEntries, demoSellerCards, LocalRegistryVerifier, CompositeVerifier, loadLocalRegistry,
} from "../src/index.js";

const NOW = new Date("2026-12-09T12:00:00.000Z");
const CCD = 1_000_000;
const dataPath = (f: string) => fileURLToPath(new URL(`../../../data/${f}`, import.meta.url));

class FakeAudit implements AuditSink {
  events: AuditEvent[] = [];
  append(purchaseId: string, type: string, payload: Record<string, unknown>): AuditEvent {
    const e = { eventId: String(this.events.length), purchaseId, type, timestamp: NOW.toISOString(), payload, prevHash: "", hash: "" };
    this.events.push(e);
    return e;
  }
  types() { return this.events.map((e) => e.type); }
}

const request = (over: Partial<PurchaseRequest> = {}): PurchaseRequest => ({
  purchaseId: "p-1", idempotencyKey: "idem-1", category: "esim", want: "Europe eSIM 5 GB for alice@example.com", ...over,
});

async function run(over: { mandate?: ReturnType<typeof demoMandate>; spentSoFar?: number; seenKeys?: Set<string>; reverse?: boolean; req?: Partial<PurchaseRequest>; humanApproved?: boolean } = {}) {
  const audit = new FakeAudit();
  const sellers = createDemoSellers();
  if (over.reverse) sellers.reverse();
  const result = await route({
    mandate: over.mandate ?? demoMandate(NOW),
    request: request(over.req),
    sellers,
    verifier: new LocalRegistryVerifier(demoRegistryEntries()),
    firewall: new PolicyFirewall({ audit }),
    spentSoFar: over.spentSoFar ?? 0,
    now: NOW,
    seenKeys: over.seenKeys ?? new Set(),
    audit,
    humanApproved: over.humanApproved,
  });
  return { result, audit };
}
const byId = (r: Awaited<ReturnType<typeof run>>["result"], id: string) => r.considered.find((e) => e.sellerAgentId === id)!;

describe("route: demo scenario", () => {
  it("selects Atlas, refuses CheapSIM (unverified) and DriftMobile (drift)", async () => {
    const { result, audit } = await run();
    expect(result.selected?.sellerAgentId).toBe("seller:atlas-esim");
    expect(result.selected?.finalQuote?.price.amount).toBe(8 * CCD);
    expect(result.selected?.finalQuote?.payTo).toBe("37rqyzsRiXyfyeUGzSEo4S7aZ3ekTkddY14HnquqZdD6PydnHE");
    expect(byId(result, "seller:cheapsim")).toMatchObject({ rejected: true, decision: { code: "SELLER_NOT_VERIFIED" } });
    const drift = byId(result, "seller:driftmobile");
    expect(drift).toMatchObject({ rejected: true, decision: { code: "QUOTE_INCREASED" } });
    expect(drift.originalQuote?.price.amount).toBe(7 * CCD);
    expect(drift.finalQuote?.price.amount).toBe(11 * CCD);
    expect(drift.finalQuote?.quoteId).not.toBe(drift.originalQuote?.quoteId);
    expect(result.selectionReason).toBe(
      "Atlas eSIM selected: verified, 8.00 CCD within policy; cheapest of 1 eligible provider(s). Refused: CheapSIM (SELLER_NOT_VERIFIED), DriftMobile (QUOTE_INCREASED).",
    );
    const types = audit.types();
    expect(types.filter((t) => t === "router.discovered")).toHaveLength(3);
    expect(types).toContain("seller.unverified");
    expect(types).toContain("router.rerouted");
    expect(types.at(-1)).toBe("router.selected");
    // the free-text "want" (which may contain PII) never reaches the audit trail
    expect(JSON.stringify(audit.events)).not.toContain("alice@example.com");
    expect(JSON.stringify(audit.events)).not.toContain("Europe eSIM 5 GB for");
  });

  it("is deterministic regardless of seller order", async () => {
    const a = await run();
    const b = await run({ reverse: true });
    expect(b.result).toEqual(a.result);
    expect(b.audit.types()).toEqual(a.audit.types());
    expect(a.result.considered.map((e) => e.sellerAgentId)).toEqual(["seller:atlas-esim", "seller:cheapsim", "seller:driftmobile"]);
  });

  it("over budget: Atlas refused OVER_TOTAL_BUDGET, nothing selected", async () => {
    const { result, audit } = await run({ spentSoFar: 45 * CCD });
    expect(result.selected).toBeNull();
    expect(byId(result, "seller:atlas-esim").decision.code).toBe("OVER_TOTAL_BUDGET");
    expect(result.selectionReason).toMatch(/^No provider selected/);
    expect(audit.types().at(-1)).toBe("router.no_provider");
  });

  it("allowQuoteIncrease lets DriftMobile through at 11 CCD, Atlas still wins on price", async () => {
    const { result } = await run({ mandate: demoMandate(NOW, { allowQuoteIncrease: true }) });
    const drift = byId(result, "seller:driftmobile");
    expect(drift.rejected).toBe(false);
    expect(drift.decision.code).toBe("ALLOWED");
    expect(drift.finalQuote?.price.amount).toBe(11 * CCD);
    expect(result.selected?.sellerAgentId).toBe("seller:atlas-esim");
    expect(result.selectionReason).toContain("cheapest of 2 eligible provider(s)");
  });

  it("replayed idempotency key: every provider DUPLICATE_REQUEST, nothing selected", async () => {
    const { result } = await run({ seenKeys: new Set(["idem-1"]) });
    expect(result.selected).toBeNull();
    expect(result.considered.every((e) => e.rejected && e.decision.code === "DUPLICATE_REQUEST")).toBe(true);
  });

  it("a fresh key is not a duplicate even when other purchases completed", async () => {
    const { result } = await run({ seenKeys: new Set(["idem-0"]) });
    expect(result.selected?.sellerAgentId).toBe("seller:atlas-esim");
  });

  it("airtime: only DriftMobile quotes; others refused with NO_QUOTE", async () => {
    const { result } = await run({ req: { category: "airtime" } });
    expect(byId(result, "seller:atlas-esim")).toMatchObject({ rejected: true, decision: { code: "CATEGORY_NOT_ALLOWED" } });
    expect(byId(result, "seller:atlas-esim").rejectionReason).toContain("NO_QUOTE");
    expect(byId(result, "seller:driftmobile").decision.code).toBe("QUOTE_INCREASED");
    expect(result.selected).toBeNull();
  });

  it("escalation: an Atlas price above the approval threshold is selected with escalate", async () => {
    const audit = new FakeAudit();
    const result = await route({
      mandate: demoMandate(NOW), request: request(), sellers: createDemoSellers({ atlasQuoteOverride: { amount: 16 * CCD } }),
      verifier: new LocalRegistryVerifier(demoRegistryEntries()), firewall: evaluate, spentSoFar: 0, now: NOW, seenKeys: new Set(), audit,
    });
    expect(result.selected?.sellerAgentId).toBe("seller:atlas-esim");
    expect(result.selected?.decision).toMatchObject({ allowed: false, escalate: true, code: "HUMAN_APPROVAL_REQUIRED" });
    expect(result.selectionReason).toContain("needs human approval");
  });
});

describe("payee binding", () => {
  it("refuses a verified seller whose card declares no payTo", async () => {
    const audit = new FakeAudit();
    const sellers = createDemoSellers().filter((x) => x.agentId === "seller:atlas-esim").map((x) => {
      const card = structuredClone(x.card) as any;
      delete card["x-trusted-checkout"].payTo;
      return { ...x, card };
    });
    const verifier = { mode: "SIMULATED" as const, async verify(x: any) { return { sellerAgentId: x.agentId, verified: true, mode: "SIMULATED" as const, source: "test", issues: [] }; } };
    const result = await route({
      mandate: demoMandate(NOW), request: request(), sellers, verifier, firewall: evaluate, spentSoFar: 0, now: NOW, seenKeys: new Set(), audit,
    });
    expect(result.selected).toBeNull();
    expect(result.considered[0].decision.code).toBe("SELLER_NOT_VERIFIED");
    expect(result.considered[0].decision.reason).toMatch(/declares no payTo/);
  });

  // Finding 7: someone else's valid badge (or registry entry) must not authenticate an attacker card and its payTo.
  const ATTACKER = "attacker-payto";
  const atlasWith = (badge: string | null, swap: boolean): SellerAgent[] => createDemoSellers().filter((x) => x.agentId === "seller:atlas-esim").map((x) => {
    const card = structuredClone(x.card);
    if (swap) card["x-trusted-checkout"]!.payTo = ATTACKER;
    return {
      ...x, card, badge,
      async quote(req, now) { const q = await x.quote(req, now); return q && { ...q, payTo: card["x-trusted-checkout"]!.payTo! }; },
      async confirm(q) { return { ...q }; },
    };
  });
  const atlasUri = "https://trusted-checkout-store.vercel.app/sellers/atlas-esim/agent-card.json";
  const atlasBytes = serialiseCard(demoSellerCards()[0].card as unknown as Record<string, unknown>);
  const hosted = () => new HostedRegistryVerifier(
    { check: async (badge): Promise<AgentRef> => ({ badge, network: "testnet", tokenId: 1, ownerAccount: "owner", status: "Active", agentUri: atlasUri, metadataHash: sha256(atlasBytes), cardHashMatches: true, badgePresent: true, valid: true, issues: [] }) },
    { fetchCard: async (uri) => { expect(uri).toBe(atlasUri); return atlasBytes; } },
  );
  const routeWith = (sellers: SellerAgent[], verifier: SellerVerifier) => route({
    mandate: demoMandate(NOW), request: request(), sellers, verifier, firewall: evaluate, spentSoFar: 0, now: NOW, seenKeys: new Set(), audit: new FakeAudit(),
  });

  it("hosted: a valid badge with a swapped card (attacker payTo) is unverified and refused", async () => {
    const result = await routeWith(atlasWith("AtlasBadge", true), hosted());
    expect(result.selected).toBeNull();
    expect(result.considered[0]).toMatchObject({ rejected: true, decision: { code: "SELLER_NOT_VERIFIED" }, verification: { verified: false, mode: "REAL" } });
    expect(result.considered[0].verification.issues).toContain("supplied Agent Card does not match the card registered for this badge");
  });
  it("hosted: the badge's own card is verified and paid to its declared account", async () => {
    const result = await routeWith(atlasWith("AtlasBadge", false), hosted());
    expect(result.selected).toMatchObject({ verification: { verified: true, mode: "REAL" }, finalQuote: { payTo: demoSellerCards()[0].card["x-trusted-checkout"]!.payTo } });
  });
  it("local fixture: a swapped card under a registered agentId is unverified and refused", async () => {
    const result = await routeWith(atlasWith(null, true), new LocalRegistryVerifier(demoRegistryEntries()));
    expect(result.selected).toBeNull();
    expect(result.considered[0]).toMatchObject({ rejected: true, decision: { code: "SELLER_NOT_VERIFIED" }, verification: { verified: false, mode: "SIMULATED" } });
    expect(result.considered[0].verification.issues.join()).toMatch(/card hash mismatch/);
  });
  it("local fixture: the registered card is verified and accepted", async () => {
    const result = await routeWith(atlasWith(null, false), new LocalRegistryVerifier(demoRegistryEntries()));
    expect(result.selected?.verification.verified).toBe(true);
  });
  it("refuses a verified verdict that covers a different card than the one presented", async () => {
    const [atlas] = demoSellerCards();
    const lying: SellerVerifier = { mode: "SIMULATED", async verify(x) { return { sellerAgentId: x.agentId, verified: true, mode: "SIMULATED", source: "test", cardHash: hashCanonical(atlas.card), issues: [] }; } };
    const result = await routeWith(atlasWith(null, true), lying);
    expect(result.selected).toBeNull();
    expect(result.considered[0].decision.reason).toMatch(/verification covers card/);
  });
});

describe("verifiers", () => {
  it("LocalRegistryVerifier verifies a registered card and rejects a tampered one", async () => {
    const v = new LocalRegistryVerifier(demoRegistryEntries());
    const [atlas] = demoSellerCards();
    const ok = await v.verify({ agentId: atlas.agentId, card: atlas.card });
    expect(ok).toMatchObject({ verified: true, mode: "SIMULATED", source: "local registry fixture (SIMULATED)", registry: "local-fixture" });
    const tampered = { ...atlas.card, "x-trusted-checkout": { role: "seller" as const, categories: ["esim" as const], payTo: "attacker" } };
    const bad = await v.verify({ agentId: atlas.agentId, card: tampered });
    expect(bad.verified).toBe(false);
    expect(bad.issues.join(" ")).toContain("card hash mismatch");
  });

  it("LocalRegistryVerifier rejects revoked and unknown sellers", async () => {
    const [atlas, cheap] = demoSellerCards();
    const revoked = new LocalRegistryVerifier(demoRegistryEntries().map((e) => ({ ...e, status: "Revoked" as const })));
    expect((await revoked.verify({ agentId: atlas.agentId, card: atlas.card })).issues.join(" ")).toContain("Revoked");
    const v = new LocalRegistryVerifier(demoRegistryEntries());
    expect((await v.verify({ agentId: cheap.agentId, card: cheap.card })).verified).toBe(false);
  });

  it("CompositeVerifier uses primary for badged sellers, falls back otherwise or on error", async () => {
    const [atlas] = demoSellerCards();
    const local = new LocalRegistryVerifier(demoRegistryEntries());
    const real: SellerVerifier = { mode: "REAL", verify: async (s) => ({ sellerAgentId: s.agentId, verified: true, mode: "REAL", source: "hosted", issues: [] }) };
    const broken: SellerVerifier = { mode: "REAL", verify: async () => { throw new Error("offline"); } };
    expect((await new CompositeVerifier(real, local).verify({ agentId: atlas.agentId, card: atlas.card, badge: "B1" })).mode).toBe("REAL");
    expect((await new CompositeVerifier(real, local).verify({ agentId: atlas.agentId, card: atlas.card })).mode).toBe("SIMULATED");
    const fb = await new CompositeVerifier(broken, local).verify({ agentId: atlas.agentId, card: atlas.card, badge: "B1" });
    expect(fb).toMatchObject({ mode: "SIMULATED", verified: true });
    expect(fb.issues[0]).toContain("offline");
  });

  it("CompositeVerifier with badgeless: primary sends badgeless sellers to the live check", async () => {
    const [atlas] = demoSellerCards();
    const local = new LocalRegistryVerifier(demoRegistryEntries());
    const real: SellerVerifier = { mode: "REAL", async verify(x) { return { sellerAgentId: x.agentId, verified: false, mode: "REAL", source: "hosted", issues: ["no Verified by Concordium badge"] }; } };
    const r = await new CompositeVerifier(real, local, { badgeless: "primary" }).verify({ agentId: "seller:cheapsim", card: atlas.card, badge: null });
    expect(r).toMatchObject({ mode: "REAL", verified: false });
  });

  it("registered sellers present their testnet badge; CheapSIM has none", () => {
    const byId = Object.fromEntries(demoSellerCards().map((c) => [c.agentId, c]));
    expect(byId["seller:atlas-esim"].badge).toMatch(/^JyP9/);
    expect(byId["seller:driftmobile"].badge).toMatch(/^JyP9/);
    expect(byId["seller:cheapsim"].badge).toBeNull();
    for (const id of ["seller:atlas-esim", "seller:driftmobile"]) expect(new URL(byId[id].card.url).origin).toBe("https://trusted-checkout-store.vercel.app");
  });

  it("data/local-registry.json and data/seller-agent-cards.json match the runtime cards", () => {
    expect(loadLocalRegistry(dataPath("local-registry.json"))).toEqual(demoRegistryEntries());
    const cards = JSON.parse(readFileSync(dataPath("seller-agent-cards.json"), "utf8"));
    expect(cards).toEqual(demoSellerCards());
    for (const e of demoRegistryEntries()) expect(e.cardHash).toBe(hashCanonical(cards.find((c: { agentId: string }) => c.agentId === e.agentId).card));
  });
});
