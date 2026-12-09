import { describe, it, expect } from "vitest";
import { x402Client } from "@x402/core/client";
import { agentX402Config, agentPaymentPolicy, TESTNET } from "../src/checkout-client.js";

// Scheme stand-in that, like the Concordium scheme, reports USDR as its default asset.
const scheme = {
  scheme: "exact",
  findDefaultAsset: (asset: string) => (asset === "USDR" ? { symbol: "USDR", decimals: 6, address: "USDR" } : undefined),
  createPaymentPayload: async () => ({})
};
const req = (asset: string, amount: string, network = TESTNET, payTo = "store") => ({ scheme: "exact", network, asset, amount, payTo, maxTimeoutSeconds: 60, extra: {} });
const client = () => x402Client.fromConfig(agentX402Config(scheme, "CCD", "50000000"));

describe("agent x402 payment policy", () => {
  it("pays CCD on testnet up to the cap", () => {
    expect(client().selectPaymentRequirements(2, [req("CCD", "50000000")] as any)).toMatchObject({ asset: "CCD", amount: "50000000" });
  });

  it("refuses the scheme's default asset (USDR) even though spendControls would let it through uncapped", () => {
    expect(() => client().selectPaymentRequirements(2, [req("USDR", "999999999999")] as any)).toThrow(/filtered out by policies/);
  });

  it("picks CCD when a store offers USDR alongside it", () => {
    expect(client().selectPaymentRequirements(2, [req("USDR", "1"), req("CCD", "8000000")] as any)).toMatchObject({ asset: "CCD" });
  });

  it("refuses CCD above the cap", () => {
    expect(() => client().selectPaymentRequirements(2, [req("CCD", "50000001")] as any)).toThrow();
  });

  it("refuses other networks and malformed amounts", () => {
    const policy = agentPaymentPolicy("CCD", "50000000");
    expect(policy(2, [req("CCD", "1", "ccd:9dd9ca4d19e9393877d2c44b70f89acb"), req("CCD", "1.5"), req("CCD", "")])).toEqual([]);
  });

  it("rejects a non-integer cap", () => {
    expect(() => agentPaymentPolicy("CCD", "50.0")).toThrow(/integer atomic/);
  });
  it("with a payTo pin, refuses a 402 that names another account", () => {
    const pinned = x402Client.fromConfig(agentX402Config(scheme, "CCD", "8000000", { payTo: "store", exactAmountAtomic: "8000000" }));
    expect(pinned.selectPaymentRequirements(2, [req("CCD", "8000000")] as any)).toMatchObject({ payTo: "store" });
    expect(() => pinned.selectPaymentRequirements(2, [req("CCD", "8000000", TESTNET, "attacker")] as any)).toThrow(/filtered out by policies/);
  });

  it("with an exact-amount pin, refuses a lower or higher amount", () => {
    const policy = agentPaymentPolicy("CCD", "8000000", { exactAmountAtomic: "8000000" });
    expect(policy(2, [req("CCD", "7999999"), req("CCD", "8000001")])).toEqual([]);
    expect(policy(2, [req("CCD", "8000000")])).toHaveLength(1);
  });

  it("rejects empty or malformed pins", () => {
    expect(() => agentPaymentPolicy("CCD", "1", { payTo: "" })).toThrow(/payTo/);
    expect(() => agentPaymentPolicy("CCD", "1", { exactAmountAtomic: "1.0" })).toThrow(/integer atomic/);
  });
});
