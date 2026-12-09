import { describe, it, expect } from "vitest";
import { validateMandate, mandateHash, mandateStatus, revokeMandate, demoMandate, remainingBudget } from "../src/index.js";

const NOW = new Date("2026-12-09T12:00:00.000Z");
const valid = () => demoMandate(NOW);

describe("validateMandate", () => {
  it("accepts the demo mandate", () => {
    const r = validateMandate(valid());
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.mandate).toEqual(valid());
  });

  it("rejects non-objects", () => {
    expect(validateMandate(null).ok).toBe(false);
    expect(validateMandate([]).ok).toBe(false);
  });

  const bad: [string, Record<string, unknown>][] = [
    ["id", { id: "" }],
    ["version", { version: 2 }],
    ["principalRef email", { principalRef: "alice@example.com" }],
    ["principalRef whitespace", { principalRef: "Alice Smith" }],
    ["principalVerification", { principalVerification: { method: "passport", statement: "", proofHash: null, mode: "REAL" } }],
    ["principalVerification mode", { principalVerification: { method: "none", statement: "", proofHash: null, mode: "FAKE" } }],
    ["buyerAgentId", { buyerAgentId: 1 }],
    ["asset", { asset: "" }],
    ["decimals", { decimals: 1.5 }],
    ["maxPerPurchase float", { maxPerPurchase: 1.5 }],
    ["maxPerPurchase negative", { maxPerPurchase: -1 }],
    ["totalBudget unsafe", { totalBudget: Number.MAX_SAFE_INTEGER + 2 }],
    ["humanApprovalAbove string", { humanApprovalAbove: "15" }],
    ["maxPerPurchase > totalBudget", { maxPerPurchase: 60_000_000 }],
    ["allowedCategories empty", { allowedCategories: [] }],
    ["allowedCategories unknown", { allowedCategories: ["esim", "weapons"] }],
    ["requireVerifiedSeller", { requireVerifiedSeller: "yes" }],
    ["allowQuoteIncrease", { allowQuoteIncrease: 0 }],
    ["revoked", { revoked: undefined }],
    ["issuedAt", { issuedAt: "yesterday" }],
    ["expiresAt", { expiresAt: "2026-13-45T00:00:00Z" }],
    ["expiresAt <= issuedAt", { expiresAt: NOW.toISOString() }],
  ];
  for (const [name, patch] of bad) {
    it(`rejects invalid ${name}`, () => {
      const r = validateMandate({ ...valid(), ...patch });
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.errors.length).toBeGreaterThan(0);
    });
  }
});

describe("status, revocation, budget", () => {
  it("is active inside the window, expired after, not yet valid before", () => {
    const m = valid();
    expect(mandateStatus(m, NOW)).toBe("active");
    expect(mandateStatus(m, new Date("2026-12-10T12:00:00.000Z"))).toBe("expired");
    expect(mandateStatus(m, new Date("2026-12-09T11:59:59.000Z"))).toBe("not_yet_valid");
  });

  it("revokeMandate returns a revoked copy without mutating the original", () => {
    const m = valid();
    const r = revokeMandate(m);
    expect(r.revoked).toBe(true);
    expect(m.revoked).toBe(false);
    expect(mandateStatus(r, NOW)).toBe("revoked");
  });

  it("remainingBudget", () => {
    expect(remainingBudget(valid(), 8_000_000)).toBe(42_000_000);
    expect(remainingBudget(valid(), 60_000_000)).toBe(0);
    expect(() => remainingBudget(valid(), 1.5)).toThrow();
  });
});

describe("mandateHash", () => {
  it("is deterministic regardless of key order", () => {
    const m = valid();
    const reordered = Object.fromEntries(Object.entries(m).reverse()) as typeof m;
    expect(mandateHash(m)).toBe(mandateHash(reordered));
    expect(mandateHash(m)).toMatch(/^[0-9a-f]{64}$/);
  });
  it("changes when any field changes", () => {
    const m = valid();
    expect(mandateHash({ ...m, totalBudget: m.totalBudget + 1 })).not.toBe(mandateHash(m));
    expect(mandateHash(revokeMandate(m))).not.toBe(mandateHash(m));
  });
});
