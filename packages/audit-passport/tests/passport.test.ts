import { describe, expect, it } from "vitest";
import { buildPassport, passportHash, tamperCopy, validatePassport } from "../src/index.js";
import { mandate, mandateHash, payment, route, sampleChain } from "./fixtures.js";

const build = (events = sampleChain().events()) => buildPassport({
  purchaseId: "p-1", mandate, mandateHash, policyVersion: "v1", route, payment,
  deliveryEvidenceHash: "c".repeat(64), finalState: "completed", events, anchor: null,
  generatedAt: "2026-12-09T10:05:00.000Z"
});

describe("buildPassport", () => {
  it("builds a valid passport from route, payment and chain", () => {
    const events = sampleChain().events();
    const p = build(events);
    expect(validatePassport(p)).toEqual({ ok: true });
    expect(p.eventChainHead).toBe(events[events.length - 1]!.hash);
    expect(p.eventCount).toBe(4);
    expect(p.selectedProvider).toBe("seller-a");
    expect(p.sellerAgentId).toBe("seller-a");
    expect(p.originalQuote?.quoteId).toBe("q-1");
    expect(p.providersConsidered).toEqual([
      { sellerAgentId: "seller-a", sellerName: "Seller A", verified: true, verificationMode: "REAL", rejected: false, code: "ALLOWED", reason: null },
      { sellerAgentId: "seller-b", sellerName: "Seller B", verified: false, verificationMode: "SIMULATED", rejected: true, code: "SELLER_NOT_VERIFIED", reason: "Seller is not verified" }
    ]);
    expect(p.principalVerification).toEqual(mandate.principalVerification);
    expect(JSON.stringify(p)).not.toContain("principalRef");
  });

  it("passportHash is deterministic", () => {
    expect(passportHash(build())).toBe(passportHash(build()));
    expect(passportHash(build())).toMatch(/^[0-9a-f]{64}$/);
  });

  it("throws on a broken chain", () => {
    const bad = tamperCopy(sampleChain().events(), 0, (e) => { e.payload.want = "x"; });
    expect(() => build(bad)).toThrow(/chain invalid at index 0/);
  });

  it("handles no selected provider", () => {
    const p = buildPassport({
      purchaseId: "p-2", mandate, mandateHash, policyVersion: "v1", route: { ...route, selected: null }, payment: null,
      deliveryEvidenceHash: null, finalState: "blocked", events: [], anchor: null, generatedAt: "2026-12-09T10:05:00.000Z"
    });
    expect(validatePassport(p)).toEqual({ ok: true });
    expect(p.selectedProvider).toBeNull();
    expect(p.finalQuote).toBeNull();
  });
});

describe("validatePassport", () => {
  it("rejects non-objects", () => {
    expect(validatePassport(null).ok).toBe(false);
    expect(validatePassport("x").ok).toBe(false);
  });

  it("rejects missing/invalid fields", () => {
    const p = build() as unknown as Record<string, unknown>;
    const bad = { ...p, passportVersion: 2, mandateHash: "nothex", finalState: "lost", eventCount: -1 };
    delete (bad as Record<string, unknown>).purchaseId;
    const r = validatePassport(bad);
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.errors.join("\n")).toMatch(/passportVersion/);
      expect(r.errors.join("\n")).toMatch(/mandateHash/);
      expect(r.errors.join("\n")).toMatch(/finalState/);
      expect(r.errors.join("\n")).toMatch(/eventCount/);
      expect(r.errors.join("\n")).toMatch(/purchaseId/);
    }
  });

  it("rejects identity attributes in principalVerification", () => {
    const p = build();
    const bad = { ...p, principalVerification: { ...p.principalVerification, nationality: "DE" } };
    expect(validatePassport(bad).ok).toBe(false);
  });

  it("rejects float money in quotes", () => {
    const p = build();
    const bad = { ...p, finalQuote: { ...p.finalQuote!, price: { amount: 12.99, asset: "EUR", decimals: 2 } } };
    expect(validatePassport(bad).ok).toBe(false);
  });
});

describe("validatePassport consistency (shape is not truth)", () => {
  const base = () => JSON.parse(JSON.stringify(build())) as any;
  const anchorOf = (p: any, over: Record<string, unknown> = {}) => ({ mode: "REAL", chainHead: p.eventChainHead, txHash: "d".repeat(64), explorerUrl: null, verifiedOnChain: true, network: "ccd:testnet", ...over });

  it("accepts a REAL anchor on this chain's head", () => {
    const p = base(); p.anchor = anchorOf(p);
    expect(validatePassport(p)).toEqual({ ok: true });
  });
  it("rejects an anchor for another head", () => {
    const p = base(); p.anchor = anchorOf(p, { chainHead: "e".repeat(64) });
    expect(validatePassport(p).ok).toBe(false);
  });
  it("rejects verifiedOnChain without a REAL tx", () => {
    const p = base(); p.anchor = anchorOf(p, { mode: "SIMULATED" });
    expect(validatePassport(p).ok).toBe(false);
    const q = base(); q.payment = { ...q.payment, mode: "REAL", txHash: null, verifiedOnChain: true };
    expect(validatePassport(q).ok).toBe(false);
  });
  it("rejects a SIMULATED payment that carries a tx hash", () => {
    const p = base(); p.payment = { ...p.payment, mode: "SIMULATED", txHash: "f".repeat(64), verifiedOnChain: false };
    expect(validatePassport(p).ok).toBe(false);
  });
});
