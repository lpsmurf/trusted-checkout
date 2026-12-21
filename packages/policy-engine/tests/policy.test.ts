import { generateKeyPairSync } from "node:crypto";
import { describe, it, expect } from "vitest";
import type { AuditEvent, AuditSink, Quote, SellerVerification } from "@trusted-checkout/shared";
import { demoMandate, encodeBase58, revokeMandate, signMandateWithEd25519 } from "../../mandates/src/index.js";
import { evaluate, formatMoney, humanApprovalRequired, PolicyFirewall, POLICY_VERSION, type PolicyInput } from "../src/index.js";

const NOW = new Date("2026-12-09T12:00:00.000Z");
const CCD = 1_000_000;

const quote = (amount: number, over: Partial<Quote> = {}): Quote => ({
  quoteId: "q-1",
  sellerAgentId: "seller:atlas-esim",
  productId: "esim-eu-5gb",
  category: "esim",
  description: "Europe eSIM 5 GB / 30 days",
  price: { amount, asset: "CCD", decimals: 6 },
  payTo: "37rqyzsRiXyfyeUGzSEo4S7aZ3ekTkddY14HnquqZdD6PydnHE",
  expiresAt: "2026-12-09T12:10:00.000Z",
  ...over,
});
const verified: SellerVerification = { sellerAgentId: "seller:atlas-esim", verified: true, mode: "SIMULATED", source: "test", issues: [] };

const input = (over: Partial<PolicyInput> = {}): PolicyInput => ({
  mandate: demoMandate(NOW),
  quote: quote(8 * CCD),
  verification: verified,
  spentSoFar: 0,
  now: NOW,
  idempotencyKey: "k1",
  seenKeys: new Set(),
  ...over,
});

describe("formatMoney", () => {
  it("formats with integer math", () => {
    expect(formatMoney(8_000_000, 6, "CCD")).toBe("8.00 CCD");
    expect(formatMoney(1_234_567, 6, "CCD")).toBe("1.234567 CCD");
    expect(formatMoney(5, 6, "CCD")).toBe("0.000005 CCD");
    expect(formatMoney(1050, 2, "EUR")).toBe("10.50 EUR");
    expect(formatMoney(7, 0, "X")).toBe("7 X");
    expect(formatMoney(-150, 2, "EUR")).toBe("-1.50 EUR");
    expect(() => formatMoney(1.5, 2, "EUR")).toThrow();
  });
});

describe("evaluate", () => {
  it("refuses a zero price and an invalid amount already spent", () => {
    expect(evaluate(input({ quote: quote(0) }))).toMatchObject({ allowed: false, code: "ASSET_MISMATCH" });
    expect(evaluate(input({ spentSoFar: Number.NaN }))).toMatchObject({ allowed: false, code: "OVER_TOTAL_BUDGET" });
    expect(evaluate(input({ spentSoFar: -1 }))).toMatchObject({ allowed: false, code: "OVER_TOTAL_BUDGET" });
  });

  it("allows a compliant purchase", () => {
    const d = evaluate(input());
    expect(d).toMatchObject({ allowed: true, escalate: false, code: "ALLOWED", policyVersion: POLICY_VERSION });
    expect(d.reason).toContain("8.00 CCD");
  });
  it("MANDATE_INVALID", () => {
    expect(evaluate(input({ mandate: { ...demoMandate(NOW), principalRef: "a@b.c" } })).code).toBe("MANDATE_INVALID");
  });
  it("MANDATE_REVOKED", () => {
    expect(evaluate(input({ mandate: revokeMandate(demoMandate(NOW)) })).code).toBe("MANDATE_REVOKED");
  });
  it("MANDATE_EXPIRED (expired and not yet valid)", () => {
    expect(evaluate(input({ now: new Date("2026-12-11T00:00:00.000Z") })).code).toBe("MANDATE_EXPIRED");
    const d = evaluate(input({ now: new Date("2026-12-09T11:00:00.000Z") }));
    expect(d.code).toBe("MANDATE_EXPIRED");
    expect(d.reason).toContain("not yet valid");
  });
  it("DUPLICATE_REQUEST", () => {
    expect(evaluate(input({ seenKeys: new Set(["k1"]) })).code).toBe("DUPLICATE_REQUEST");
  });
  it("ASSET_MISMATCH", () => {
    expect(evaluate(input({ quote: quote(8 * CCD, { price: { amount: 800, asset: "EUR", decimals: 2 } }) })).code).toBe("ASSET_MISMATCH");
    expect(evaluate(input({ quote: quote(8 * CCD, { price: { amount: 8, asset: "CCD", decimals: 0 } }) })).code).toBe("ASSET_MISMATCH");
  });
  it("CATEGORY_NOT_ALLOWED", () => {
    expect(evaluate(input({ quote: quote(8 * CCD, { category: "gift_card" }) })).code).toBe("CATEGORY_NOT_ALLOWED");
  });
  it("SELLER_NOT_VERIFIED, only when the mandate requires it", () => {
    const unv = { ...verified, verified: false, issues: ["not in registry"] };
    const d = evaluate(input({ verification: unv }));
    expect(d.code).toBe("SELLER_NOT_VERIFIED");
    expect(d.reason).toContain("not in registry");
    expect(evaluate(input({ verification: unv, mandate: demoMandate(NOW, { requireVerifiedSeller: false }) })).code).toBe("ALLOWED");
  });
  it("QUOTE_EXPIRED", () => {
    expect(evaluate(input({ quote: quote(8 * CCD, { expiresAt: "2026-12-09T11:59:59.000Z" }) })).code).toBe("QUOTE_EXPIRED");
  });
  it("QUOTE_INCREASED unless allowQuoteIncrease", () => {
    const d = evaluate(input({ quote: quote(11 * CCD), originalQuote: quote(7 * CCD) }));
    expect(d.code).toBe("QUOTE_INCREASED");
    expect(d.reason).toContain("11.00 CCD");
    expect(d.reason).toContain("7.00 CCD");
    expect(evaluate(input({ quote: quote(11 * CCD), originalQuote: quote(7 * CCD), mandate: demoMandate(NOW, { allowQuoteIncrease: true }) })).code).toBe("ALLOWED");
    expect(evaluate(input({ quote: quote(7 * CCD), originalQuote: quote(8 * CCD) })).code).toBe("ALLOWED");
  });
  it("OVER_PER_PURCHASE_LIMIT", () => {
    const d = evaluate(input({ quote: quote(21 * CCD) }));
    expect(d.code).toBe("OVER_PER_PURCHASE_LIMIT");
    expect(d.reason).toContain("20.00 CCD");
  });
  it("OVER_TOTAL_BUDGET", () => {
    const d = evaluate(input({ spentSoFar: 45 * CCD }));
    expect(d.code).toBe("OVER_TOTAL_BUDGET");
    expect(d.reason).toContain("50.00 CCD");
    expect(evaluate(input({ spentSoFar: 42 * CCD })).code).toBe("ALLOWED");
  });
  it("HUMAN_APPROVAL_REQUIRED escalates, humanApproved passes", () => {
    const d = evaluate(input({ quote: quote(16 * CCD) }));
    expect(d).toMatchObject({ allowed: false, escalate: true, code: "HUMAN_APPROVAL_REQUIRED" });
    expect(evaluate(input({ quote: quote(15 * CCD) })).code).toBe("ALLOWED");
    expect(evaluate(input({ quote: quote(16 * CCD), humanApproved: true })).code).toBe("ALLOWED");
  });

  it("verifies Ed25519 signed mandates and rejects tampered ones", () => {
    const { publicKey, privateKey } = generateKeyPairSync("ed25519");
    const pubDer = publicKey.export({ format: "der", type: "spki" });
    const privDer = privateKey.export({ format: "der", type: "pkcs8" });
    const publicKey32 = Uint8Array.from(pubDer.subarray(pubDer.length - 32));
    const seed32 = Uint8Array.from(privDer.subarray(privDer.length - 32));
    const signed = signMandateWithEd25519(
      demoMandate(NOW, { chain: "solana", principalRef: `solana:${encodeBase58(publicKey32)}` }),
      seed32,
      publicKey32,
      NOW
    );
    expect(evaluate(input({ mandate: signed })).code).toBe("ALLOWED");
    expect(evaluate(input({ mandate: { ...signed, maxPerPurchase: 30 * CCD } })).code).toBe("MANDATE_INVALID");
    expect(evaluate(input({ mandate: revokeMandate(signed) })).code).toBe("MANDATE_REVOKED");
  });
});

class FakeAudit implements AuditSink {
  events: AuditEvent[] = [];
  append(purchaseId: string, type: string, payload: Record<string, unknown>): AuditEvent {
    const e = { eventId: String(this.events.length), purchaseId, type, timestamp: NOW.toISOString(), payload, prevHash: "", hash: "" };
    this.events.push(e);
    return e;
  }
}

describe("PolicyFirewall", () => {
  it("writes exactly one audit event per check with the right type and no PII", () => {
    const audit = new FakeAudit();
    const fw = new PolicyFirewall({ audit });
    fw.check("p1", input());
    fw.check("p1", input({ spentSoFar: 45 * CCD }));
    fw.check("p1", input({ quote: quote(16 * CCD) }));
    expect(audit.events.map((e) => e.type)).toEqual(["policy.allowed", "policy.refused", "policy.escalated"]);
    for (const e of audit.events) {
      expect(Object.keys(e.payload).sort()).toEqual(["amount", "asset", "code", "humanApproved", "humanApprovalRequired", "policyVersion", "quoteId", "reason", "sellerAgentId"].sort());
      expect(JSON.stringify(e.payload)).not.toContain("ccd-account:");
    }
    expect(audit.events[1].payload.code).toBe("OVER_TOTAL_BUDGET");
  });

  it("records that human approval was required and given, independent of the ALLOWED decision", () => {
    const audit = new FakeAudit();
    const fw = new PolicyFirewall({ audit });
    expect(fw.check("p1", input({ quote: quote(16 * CCD), humanApproved: true })).code).toBe("ALLOWED");
    fw.check("p1", input());
    expect(audit.events[0].payload).toMatchObject({ code: "ALLOWED", humanApprovalRequired: true, humanApproved: true });
    expect(audit.events[1].payload).toMatchObject({ humanApprovalRequired: false, humanApproved: false });
  });

  it("humanApprovalRequired compares amount to the threshold only", () => {
    const m = demoMandate(NOW);
    expect(humanApprovalRequired(m, m.humanApprovalAbove)).toBe(false);
    expect(humanApprovalRequired(m, m.humanApprovalAbove + 1)).toBe(true);
  });
});
