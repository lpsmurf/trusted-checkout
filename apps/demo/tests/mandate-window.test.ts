import { describe, expect, it } from "vitest";
import { validateMandate } from "@trusted-checkout/mandates";
import { mandateForRun, realMandateProblem } from "../src/mandate-window.js";

const NOW = new Date("2027-02-01T12:00:00.000Z");
const stored = {
  id: "mandate-demo-001", version: 1, principalRef: "ccd-account:4d7218sWLK55SJjoiZy9vzcsuM6bxwUi1tbkeZ2VJCAQviMHf6",
  principalVerification: { method: "concordium-id-zk", statement: "age>=18", proofHash: null, mode: "SIMULATED" },
  buyerAgentId: "ccd:testnet:cis8004:12802.0:x", asset: "CCD", decimals: 6, maxPerPurchase: 20000000, totalBudget: 50000000,
  allowedCategories: ["esim"], requireVerifiedSeller: true, allowQuoteIncrease: false, humanApprovalAbove: 15000000,
  issuedAt: "2026-12-09T00:00:00.000Z", expiresAt: "2026-12-31T00:00:00.000Z", revoked: false
};

describe("mandate validity window per settlement mode", () => {
  it("REAL uses the stored mandate as is, so an expired one is refused with a re-issue message", () => {
    const { mandate, refreshed } = mandateForRun(stored, "REAL", NOW);
    expect(refreshed).toBe(false);
    expect(mandate.expiresAt).toBe(stored.expiresAt);
    const mv = validateMandate(mandate);
    if (!mv.ok) throw new Error(String(mv.errors));
    expect(realMandateProblem(mv.mandate, NOW)).toMatch(/is expired .*Re-issue the mandate/);
  });

  it("REAL accepts a stored mandate that is still active", () => {
    const mv = validateMandate(mandateForRun(stored, "REAL", new Date("2026-12-10T00:00:00Z")).mandate);
    if (!mv.ok) throw new Error(String(mv.errors));
    expect(realMandateProblem(mv.mandate, new Date("2026-12-10T00:00:00Z"))).toBeNull();
  });

  it("SIMULATED refreshes the window to a new 24 h so the offline demo runs any day", () => {
    const { mandate, refreshed } = mandateForRun(stored, "SIMULATED", NOW);
    expect(refreshed).toBe(true);
    expect(mandate.issuedAt).toBe("2027-02-01T11:59:00.000Z");
    expect(mandate.expiresAt).toBe("2027-02-02T12:00:00.000Z");
    expect(stored.expiresAt).toBe("2026-12-31T00:00:00.000Z");
  });
});
