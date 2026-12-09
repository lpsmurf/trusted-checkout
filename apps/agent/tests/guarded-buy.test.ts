import { afterEach, describe, expect, it, vi } from "vitest";

// Fake Concordium scheme: signs nothing, returns a payload shaped like ExactConcordiumScheme's
// (payload.signedTransaction.header with sender + nonce), and records the requirements it signed.
const signedFor: any[] = [];
vi.mock("@x402/concordium/exact/client", () => ({
  ExactConcordiumScheme: class {
    scheme = "exact";
    async createPaymentPayload(x402Version: number, r: any) {
      signedFor.push(r);
      return { x402Version, payload: { signedTransaction: { version: 1, header: { sender: AGENT, nonce: 42, expiry: 1, executionEnergyAmount: 1 }, payload: {}, signatures: {} } } };
    }
  }
}));

import { createCheckoutClient, mergePins, signedPaymentOf, TESTNET } from "../src/checkout-client.js";
import { BuyRefused, buyGuardFromEnv, guardedBuyer, toAtomicUnits } from "../src/guarded-buy.js";

const AGENT = "3kBx2h5Y2veb4hZgAJWPrr8RyQESKm5TjzF3ti1QQ4VSYLwK1G";
const STORE = "4UC8o4m8AgTxt5VBFMdLwMCwwJQVJwjesNzW7RPXkACynrULmd";
const TX = "a".repeat(64);
const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64");

/** Store stand-in: 402 with the given offer, then 200 + PAYMENT-RESPONSE once a payment header arrives. */
function fakeStore(offer: { payTo: string; amount: string; asset?: string }) {
  return vi.fn(async (input: any, init?: any) => {
    const req = input instanceof Request ? input : new Request(input, init);
    if (req.url.endsWith("/catalog")) return Response.json([{ id: "esim-eu-5gb", price: "8.00", asset: "CCD", priceAtomic: "8000000" }]);
    if (req.headers.get("payment-signature") || req.headers.get("x-payment")) {
      return new Response(JSON.stringify({ fulfilmentCode: "TESTNET-X" }), { status: 200, headers: { "PAYMENT-RESPONSE": b64({ success: true, transaction: TX, network: TESTNET }) } });
    }
    const accepts = [{ scheme: "exact", network: TESTNET, asset: offer.asset ?? "CCD", amount: offer.amount, payTo: offer.payTo, maxTimeoutSeconds: 60, extra: { feePayer: STORE } }];
    return new Response("{}", { status: 402, headers: { "PAYMENT-REQUIRED": b64({ x402Version: 2, resource: { url: req.url }, accepts }) } });
  });
}

const client = (o: Partial<Parameters<typeof createCheckoutClient>[0]> = {}) =>
  createCheckoutClient({ storeUrl: "https://store.test", badge: "b", account: AGENT, privateKey: "11".repeat(32), asset: "CCD", maxAmountAtomic: "50000000", ...o });

afterEach(() => { vi.unstubAllGlobals(); signedFor.length = 0; });

describe("checkout client: pins at signing time + signed payment capture", () => {
  it("reports sender + nonce of the payment it signed", async () => {
    vi.stubGlobal("fetch", fakeStore({ payTo: STORE, amount: "8000000" }));
    const r: any = await client().buy("esim-eu-5gb", { payTo: STORE, exactAmountAtomic: "8000000" });
    expect(r).toMatchObject({ status: 200, txHash: TX, signed: { sender: AGENT, nonce: "42" } });
    expect(signedFor[0]).toMatchObject({ payTo: STORE, amount: "8000000" });
  });

  it("refuses to sign when the 402 names another payee or price than the per-call pins", async () => {
    vi.stubGlobal("fetch", fakeStore({ payTo: AGENT, amount: "8000000" }));
    await expect(client().buy("esim-eu-5gb", { payTo: STORE, exactAmountAtomic: "8000000" })).rejects.toThrow();
    vi.stubGlobal("fetch", fakeStore({ payTo: STORE, amount: "9000000" }));
    await expect(client().buy("esim-eu-5gb", { payTo: STORE, exactAmountAtomic: "8000000" })).rejects.toThrow();
    expect(signedFor).toHaveLength(0);
  });

  it("per-call pins cannot loosen the client's pins", () => {
    expect(() => mergePins({ payTo: STORE }, { payTo: AGENT })).toThrow(/contradicts/);
    expect(mergePins({ payTo: STORE }, { exactAmountAtomic: "5" })).toEqual({ payTo: STORE, exactAmountAtomic: "5" });
  });

  it("signedPaymentOf ignores payloads without sender + integer nonce", () => {
    expect(signedPaymentOf({ payload: { signedTransaction: { header: { sender: AGENT, nonce: "7" } } } })).toEqual({ sender: AGENT, nonce: "7" });
    expect(signedPaymentOf({ payload: {} })).toBeNull();
    expect(signedPaymentOf({ payload: { signedTransaction: { header: { sender: AGENT, nonce: "x" } } } })).toBeNull();
  });
});

describe("buy guard from env", () => {
  it("refuses to buy without STORE_PAY_TO", () => {
    expect(() => buyGuardFromEnv({})).toThrow(/STORE_PAY_TO is not set/);
  });
  it("defaults the process budget to 20 units of the asset", () => {
    expect(buyGuardFromEnv({ STORE_PAY_TO: STORE })).toEqual({ payTo: STORE, asset: "CCD", budgetAtomic: 20_000_000n });
    expect(buyGuardFromEnv({ STORE_PAY_TO: STORE, AGENT_BUDGET_CCD: "2.5", X402_ASSET: "USDR" }).budgetAtomic).toBe(2_500_000n);
    expect(() => toAtomicUnits("1e3", 6)).toThrow();
  });
});

describe("guardedBuyer (agent buy_product tool and scripts/demo.ts)", () => {
  const catalog = [{ id: "esim-eu-5gb", asset: "CCD", priceAtomic: "8000000" }, { id: "usdr-thing", asset: "USDR", priceAtomic: "1" }];
  const store = (r: any = { status: 200, txHash: TX, signed: { sender: AGENT, nonce: "1" } }) => ({ catalog: vi.fn(async () => catalog), buy: vi.fn(async () => r) });
  const cfg = { payTo: STORE, asset: "CCD", budgetAtomic: 20_000_000n };

  it("pins payTo from config and the exact catalogue price on every buy", async () => {
    const s = store();
    await guardedBuyer(s, cfg).buy("esim-eu-5gb");
    expect(s.buy).toHaveBeenCalledWith("esim-eu-5gb", { payTo: STORE, exactAmountAtomic: "8000000" });
  });

  it("enforces the per-process total budget in code", async () => {
    const s = store();
    const g = guardedBuyer(s, cfg);
    await g.buy("esim-eu-5gb");
    await g.buy("esim-eu-5gb");
    await expect(g.buy("esim-eu-5gb")).rejects.toMatchObject({ code: "BUDGET_EXCEEDED" });
    expect(s.buy).toHaveBeenCalledTimes(2);
    expect(g.spentAtomic).toBe(16_000_000n);
  });

  it("reserves before paying so concurrent buys cannot overspend", async () => {
    const s = store();
    const g = guardedBuyer(s, cfg);
    const rs = await Promise.allSettled([g.buy("esim-eu-5gb"), g.buy("esim-eu-5gb"), g.buy("esim-eu-5gb")]);
    expect(rs.filter((r) => r.status === "fulfilled")).toHaveLength(2);
    expect(s.buy).toHaveBeenCalledTimes(2);
  });

  it("releases the reservation only when nothing was signed or broadcast; keeps it on a throw", async () => {
    const g = guardedBuyer(store({ status: 403, txHash: null, signed: null }), cfg);
    await g.buy("esim-eu-5gb");
    expect(g.spentAtomic).toBe(0n);
    const s = { catalog: async () => catalog, buy: vi.fn(async () => { throw new Error("network"); }) };
    const g2 = guardedBuyer(s, cfg);
    await expect(g2.buy("esim-eu-5gb")).rejects.toThrow("network");
    expect(g2.spentAtomic).toBe(8_000_000n);
  });

  it("refuses unknown products and other assets before paying", async () => {
    const s = store();
    await expect(guardedBuyer(s, cfg).buy("nope")).rejects.toBeInstanceOf(BuyRefused);
    await expect(guardedBuyer(s, cfg).buy("usdr-thing")).rejects.toMatchObject({ code: "ASSET_MISMATCH" });
    expect(s.buy).not.toHaveBeenCalled();
  });
});

describe("Mastra shopper wiring", () => {
  it("refuses to build without STORE_PAY_TO (payee never taken from the 402)", async () => {
    const { buildShopper } = await import("../src/agent.js");
    await expect(buildShopper({ AGENT_ACCOUNT: AGENT, AGENT_PRIVATE_KEY: "11".repeat(32) })).rejects.toThrow(/STORE_PAY_TO is not set/);
  });
});
