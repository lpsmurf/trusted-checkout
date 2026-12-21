import { beforeEach, describe, expect, it, vi } from "vitest";
import type { StoreConfig } from "@trusted-checkout/shared";

const mocks = vi.hoisted(() => {
  const state = {
    middlewareArgs: [] as any[],
    servers: [] as any[],
    httpClients: [] as any[],
    signers: [] as any[],
    facilitatorRegisters: [] as any[],
    serverSchemes: [] as any[],
    facilitatorSchemes: [] as any[]
  };

  class ResourceServer {
    afterSettle?: (ctx: any) => Promise<void>;
    settleFailure?: (ctx: any) => Promise<void>;
    registrations: any[] = [];
    constructor(public facilitator: any) { state.servers.push(this); }
    register(network: any, scheme: any) { this.registrations.push([network, scheme]); return this; }
    onAfterSettle(cb: (ctx: any) => Promise<void>) { this.afterSettle = cb; return this; }
    onSettleFailure(cb: (ctx: any) => Promise<void>) { this.settleFailure = cb; return this; }
  }

  class HTTPClient {
    constructor(public options: any) { state.httpClients.push(this); }
  }

  class Facilitator {
    register(network: any, scheme: any) {
      state.facilitatorRegisters.push([network, scheme]);
      return this;
    }
  }

  class ServerScheme {
    constructor() { state.serverSchemes.push(this); }
  }

  class FacilitatorScheme {
    constructor(public options: any) { state.facilitatorSchemes.push(this); }
  }

  return { state, ResourceServer, HTTPClient, Facilitator, ServerScheme, FacilitatorScheme };
});

vi.mock("@x402/express", () => ({
  x402ResourceServer: mocks.ResourceServer,
  paymentMiddleware: vi.fn((routes: any, server: any) => {
    const handler = vi.fn();
    mocks.state.middlewareArgs.push([routes, server, handler]);
    return handler;
  })
}));
vi.mock("@x402/core/server", () => ({ HTTPFacilitatorClient: mocks.HTTPClient }));
vi.mock("@x402/core/facilitator", () => ({ x402Facilitator: mocks.Facilitator }));
vi.mock("@x402/concordium/exact/server", () => ({ ExactConcordiumScheme: mocks.ServerScheme }));
vi.mock("@x402/concordium/exact/facilitator", () => ({ ExactConcordiumScheme: mocks.FacilitatorScheme }));
vi.mock("@x402/concordium", () => ({
  getExplorerTxUrl: vi.fn((hash: string) => `explorer:${hash}`),
  toConcordiumFacilitatorSigner: vi.fn((address: string, key: string, options: any) => {
    const signer = { address, key, options };
    mocks.state.signers.push(signer);
    return signer;
  })
}));

import { createFacilitator, createPaywall, decodePaymentHeader, payerAndNonce } from "../src/index.js";

const cfg = (over: Partial<StoreConfig> = {}): StoreConfig => ({
  network: "ccd:testnet",
  grpcHost: "node.test",
  grpcPort: 20000,
  registryApi: "https://registry.test",
  trustedRegistry: "12802.0",
  payTo: "store-account",
  asset: "CCD",
  assetDecimals: 6,
  facilitatorUrl: null,
  facilitatorAddress: null,
  facilitatorKey: null,
  spendCapDaily: 50,
  grantTtlHours: 24,
  sanctions: [],
  identityProviders: [],
  databaseUrl: ":memory:",
  databaseAuthToken: null,
  ...over
});

beforeEach(() => {
  for (const value of Object.values(mocks.state)) value.length = 0;
});

describe("decodePaymentHeader", () => {
  it("returns null for an absent or empty header", () => {
    expect(decodePaymentHeader(undefined)).toBeNull();
    expect(decodePaymentHeader("")).toBeNull();
  });

  it("decodes a base64-encoded x402 payload", () => {
    const payload = { x402Version: 2, payload: { sender: "agent", nonce: 7 } };
    expect(decodePaymentHeader(Buffer.from(JSON.stringify(payload)).toString("base64"))).toEqual(payload);
  });

  it("accepts raw JSON for compatibility", () => {
    expect(decodePaymentHeader('{"payload":{"sender":"agent"}}')).toEqual({ payload: { sender: "agent" } });
  });

  it.each(["not-json", "eyJicm9rZW4i", "%%%", "bnVsbA=="])('returns null for malformed or non-object input %j', (header) => {
    expect(decodePaymentHeader(header)).toBeNull();
  });
});

describe("payerAndNonce", () => {
  it("reads sender and nonce from the nested Concordium signed transaction", () => {
    expect(payerAndNonce({ payload: { signedTransaction: { header: { sender: "agent-1", nonce: 42 } } } })).toEqual({ payer: "agent-1", nonce: "42" });
  });

  it("reads the alternate top-level signedTransaction shape", () => {
    expect(payerAndNonce({ signedTransaction: { header: { sender: "agent-2", nonce: "9" } } })).toEqual({ payer: "agent-2", nonce: "9" });
  });

  it("never trusts an unsigned outer payload.sender when the signed header has no sender", () => {
    expect(payerAndNonce({ payload: { sender: "spoofed", signedTransaction: { header: { nonce: 3 } } } })).toEqual({ payer: "", nonce: "3" });
  });

  it("prefers the cryptographically signed header sender over an outer sender", () => {
    expect(payerAndNonce({ payload: { sender: "spoofed", signedTransaction: { header: { sender: "signed", nonce: 1 } } } })).toEqual({ payer: "signed", nonce: "1" });
  });

  it.each([null, undefined, {}, { payload: {} }, { signedTransaction: { header: {} } }])("fails closed to empty identifiers for incomplete payload %#", (payload) => {
    expect(payerAndNonce(payload)).toEqual({ payer: "", nonce: "" });
  });
});

describe("createFacilitator", () => {
  it("uses the configured remote facilitator without touching local signing credentials", () => {
    const result = createFacilitator(cfg({ facilitatorUrl: "https://facilitator.test", facilitatorAddress: "ignored", facilitatorKey: "ignored" }));
    expect(result).toBe(mocks.state.httpClients[0]);
    expect(mocks.state.httpClients[0].options).toEqual({ url: "https://facilitator.test" });
    expect(mocks.state.signers).toHaveLength(0);
  });

  it.each([
    [{}, "both missing"],
    [{ facilitatorAddress: "sponsor" }, "key missing"],
    [{ facilitatorKey: "secret" }, "address missing"]
  ] as const)("rejects incomplete local facilitator configuration: %s", (over, _label) => {
    expect(() => createFacilitator(cfg(over))).toThrow(/X402_FACILITATOR_URL.*FACILITATOR_ADDRESS.*FACILITATOR_PRIVATE_KEY/);
  });

  it("builds an in-process TLS signer and registers the configured network", () => {
    const result = createFacilitator(cfg({ facilitatorAddress: "sponsor", facilitatorKey: "private", network: "ccd:custom", grpcHost: "grpc.test", grpcPort: 1234 }));
    expect(mocks.state.signers).toEqual([{ address: "sponsor", key: "private", options: { host: "grpc.test", port: 1234, useTls: true } }]);
    expect(mocks.state.facilitatorSchemes[0].options).toEqual({ signer: mocks.state.signers[0] });
    expect(mocks.state.facilitatorRegisters[0]).toEqual(["ccd:custom", mocks.state.facilitatorSchemes[0]]);
    expect(result).toBeInstanceOf(mocks.Facilitator);
  });
});

describe("createPaywall", () => {
  const facilitator = { kind: "fake-facilitator" } as any;

  function setup(priceFor: (id: string) => string | null = vi.fn((id: string) => id === "esim/eu" ? "8000000" : null), onSettled = vi.fn(async () => {})) {
    const handler = createPaywall(cfg(), priceFor, onSettled, facilitator);
    const [routes, server, returnedHandler] = mocks.state.middlewareArgs[0];
    const offer = routes["POST /orders/*"].accepts[0];
    return { handler, routes, server, offer, priceFor, onSettled, returnedHandler };
  }

  it("registers the server scheme and returns the x402 middleware", () => {
    const { handler, server, returnedHandler } = setup();
    expect(server.facilitator).toBe(facilitator);
    expect(server.registrations).toEqual([["ccd:testnet", mocks.state.serverSchemes[0]]]);
    expect(handler).toBe(returnedHandler);
  });

  it("pins network, recipient, asset, timeout and response metadata", () => {
    const { routes, offer } = setup();
    expect(offer).toMatchObject({ scheme: "exact", network: "ccd:testnet", payTo: "store-account", maxTimeoutSeconds: 300 });
    expect(routes["POST /orders/*"]).toMatchObject({ description: "Trusted Checkout digital goods (Concordium testnet)", mimeType: "application/json" });
  });

  it("decodes the final path segment, strips trailing slashes and returns atomic units", () => {
    const { offer, priceFor } = setup();
    expect(offer.price({ adapter: { getPath: () => "/orders/esim%2Feu///" } })).toEqual({ amount: "8000000", asset: "CCD" });
    expect(vi.mocked(priceFor)).toHaveBeenCalledWith("esim/eu");
  });

  it("falls back to ctx.path when the adapter path is unavailable", () => {
    const { offer } = setup();
    expect(offer.price({ path: "/orders/esim%2Feu" })).toEqual({ amount: "8000000", asset: "CCD" });
  });

  it.each([null, "", "0", "-1", "1.5", " 1", "1e3"])("refuses an unknown or unsafe price %j rather than creating a free order", (amount) => {
    const { offer } = setup(vi.fn(() => amount));
    expect(() => offer.price({ path: "/orders/unknown" })).toThrow(/no price for product "unknown"/);
  });

  it("propagates malformed percent encoding instead of pricing the wrong product", () => {
    const { offer, priceFor } = setup();
    expect(() => offer.price({ path: "/orders/bad%ZZ" })).toThrow(URIError);
    expect(vi.mocked(priceFor)).not.toHaveBeenCalled();
  });

  it("records a successful settlement using signed payer and nonce", async () => {
    const { server, onSettled } = setup();
    await server.afterSettle({
      paymentPayload: { payload: { signedTransaction: { header: { sender: "agent", nonce: 17 } } } },
      result: { transaction: "a".repeat(64), success: true }
    });
    expect(onSettled).toHaveBeenCalledWith({ payer: "agent", nonce: "17", txHash: "a".repeat(64), success: true, error: undefined });
  });

  it("records a settlement result that the facilitator marks unsuccessful", async () => {
    const { server, onSettled } = setup();
    await server.afterSettle({
      paymentPayload: { signedTransaction: { header: { sender: "agent", nonce: "18" } } },
      result: { transaction: "b".repeat(64), success: false, errorReason: "rejected" }
    });
    expect(onSettled).toHaveBeenCalledWith({ payer: "agent", nonce: "18", txHash: "b".repeat(64), success: false, error: "rejected" });
  });

  it("records settle failures without inventing a transaction hash", async () => {
    const { server, onSettled } = setup();
    await server.settleFailure({
      paymentPayload: { payload: { signedTransaction: { header: { sender: "agent", nonce: 19 } } } },
      error: new Error("node unavailable")
    });
    expect(onSettled).toHaveBeenCalledWith({ payer: "agent", nonce: "19", txHash: "", success: false, error: "node unavailable" });
  });

  it("preserves empty payer and nonce on malformed failure payloads so callers can fail closed", async () => {
    const { server, onSettled } = setup();
    await server.settleFailure({ paymentPayload: {}, error: {} });
    expect(onSettled).toHaveBeenCalledWith({ payer: "", nonce: "", txHash: "", success: false, error: undefined });
  });
});
