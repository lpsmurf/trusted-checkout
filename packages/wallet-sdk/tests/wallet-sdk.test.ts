import { generateKeyPairSync } from "node:crypto";
import { describe, it, expect } from "vitest";
import type { AuditEvent, Quote, SellerVerification, SellerVerifier } from "@trusted-checkout/shared";
import { demoMandate, encodeBase58, signMandateWithEd25519 } from "../../mandates/src/index.js";
import { AuditChain } from "../../audit-passport/src/chain.js";
import { evaluateAgentCheckout, verifyAnchorPayload, verifyPassportChain } from "../src/index.js";

const NOW = new Date("2026-12-18T12:00:00.000Z");
const USDC = 1_000_000;

function makeSignedSolanaMandate() {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const pubDer = publicKey.export({ format: "der", type: "spki" });
  const privDer = privateKey.export({ format: "der", type: "pkcs8" });
  const publicKey32 = Uint8Array.from(pubDer.subarray(pubDer.length - 32));
  const seed32 = Uint8Array.from(privDer.subarray(privDer.length - 32));
  return signMandateWithEd25519(
    demoMandate(NOW, {
      chain: "solana",
      asset: "USDC",
      decimals: 6,
      principalRef: `solana:${encodeBase58(publicKey32)}`,
      principalVerification: {
        method: "solana-attestation",
        statement: "age>=18;nationality-not-in:BY,CU,IR,KP,RU,SY",
        proofHash: "b".repeat(64),
        mode: "SIMULATED",
      },
    }),
    seed32,
    publicKey32,
    NOW
  );
}

const makeQuote = (amount: number, over: Partial<Quote> = {}): Quote => ({
  quoteId: "q-sol-1",
  sellerAgentId: "seller:atlas-esim",
  productId: "esim-eu-5gb",
  category: "esim",
  description: "Europe eSIM 5 GB / 30 days",
  price: { amount, asset: "USDC", decimals: 6 },
  payTo: "At1as111111111111111111111111111111111111111",
  expiresAt: "2026-12-18T12:10:00.000Z",
  ...over,
});

const verifiedSeller: SellerVerification = {
  sellerAgentId: "seller:atlas-esim",
  verified: true,
  mode: "SIMULATED",
  source: "local registry fixture",
  issues: [],
};

describe("evaluateAgentCheckout (Wallet Guardrail SDK)", () => {
  it("ALLOWS a verified seller within a signed Solana mandate", async () => {
    const mandate = makeSignedSolanaMandate();
    const res = await evaluateAgentCheckout({
      purchaseId: "p-1",
      idempotencyKey: "k-1",
      mandate,
      quote: makeQuote(8 * USDC),
      verification: verifiedSeller,
      spentSoFar: 0,
      now: NOW,
    });
    expect(res.verdict).toBe("ALLOW");
    expect(res.code).toBe("ALLOWED");
    expect(res.challengeHash).toMatch(/^[0-9a-f]{64}$/);
    expect(res.budget).toMatchObject({
      asset: "USDC",
      amount: 8 * USDC,
      amountFormatted: "8.00 USDC",
      remainingBefore: 50 * USDC,
      remainingAfter: 42 * USDC,
    });
    expect(res.escalation).toBeUndefined();
  });

  it("BLOCKS an unverified seller (CheapSIM)", async () => {
    const res = await evaluateAgentCheckout({
      purchaseId: "p-2",
      idempotencyKey: "k-2",
      mandate: makeSignedSolanaMandate(),
      quote: makeQuote(5 * USDC, { sellerAgentId: "seller:cheapsim" }),
      verification: {
        sellerAgentId: "seller:cheapsim",
        verified: false,
        mode: "SIMULATED",
        source: "local registry fixture",
        issues: ["no badge"],
      },
      spentSoFar: 0,
      now: NOW,
    });
    expect(res.verdict).toBe("BLOCK");
    expect(res.code).toBe("SELLER_NOT_VERIFIED");
    expect(res.challengeHash).toBeNull();
    expect(res.budget.remainingAfter).toBe(50 * USDC);
  });

  it("BLOCKS quote drift (DriftMobile 7 -> 11 USDC)", async () => {
    const res = await evaluateAgentCheckout({
      purchaseId: "p-3",
      idempotencyKey: "k-3",
      mandate: makeSignedSolanaMandate(),
      originalQuote: makeQuote(7 * USDC, { sellerAgentId: "seller:driftmobile" }),
      quote: makeQuote(11 * USDC, { sellerAgentId: "seller:driftmobile" }),
      verification: { ...verifiedSeller, sellerAgentId: "seller:driftmobile" },
      spentSoFar: 0,
      now: NOW,
    });
    expect(res.verdict).toBe("BLOCK");
    expect(res.code).toBe("QUOTE_INCREASED");
  });

  it("ESCALATES above humanApprovalAbove with a Solana Action Blink URL bound to challengeHash", async () => {
    const res = await evaluateAgentCheckout({
      purchaseId: "p-4",
      idempotencyKey: "k-4",
      mandate: makeSignedSolanaMandate(),
      quote: makeQuote(18 * USDC),
      verification: verifiedSeller,
      spentSoFar: 0,
      now: NOW,
      actionBaseUrl: "https://trusted-checkout-store.vercel.app",
    });
    expect(res.verdict).toBe("ESCALATE");
    expect(res.code).toBe("HUMAN_APPROVAL_REQUIRED");
    expect(res.challengeHash).toMatch(/^[0-9a-f]{64}$/);
    expect(res.escalation?.blinkUrl).toContain("solana-action:https://trusted-checkout-store.vercel.app/api/actions/approve/appr-");
  });

  it("BLOCKS tampered signed mandates and fails closed on verifier errors", async () => {
    const tampered = { ...makeSignedSolanaMandate(), totalBudget: 999 * USDC };
    const r1 = await evaluateAgentCheckout({
      purchaseId: "p-5",
      idempotencyKey: "k-5",
      mandate: tampered,
      quote: makeQuote(8 * USDC),
      verification: verifiedSeller,
      spentSoFar: 0,
      now: NOW,
    });
    expect(r1.verdict).toBe("BLOCK");
    expect(r1.code).toBe("MANDATE_INVALID");

    const throwingVerifier: SellerVerifier = {
      mode: "REAL",
      async verify() {
        throw new Error("RPC 503");
      },
    };
    const r2 = await evaluateAgentCheckout({
      purchaseId: "p-6",
      idempotencyKey: "k-6",
      mandate: makeSignedSolanaMandate(),
      quote: makeQuote(8 * USDC),
      sellerVerifier: throwingVerifier,
      seller: {
        agentId: "seller:atlas-esim",
        card: {
          protocolVersion: "0.3.0",
          name: "Atlas",
          description: "Atlas eSIM",
          url: "https://example.com",
          version: "1.0.0",
          capabilities: { streaming: false, extensions: [] },
          defaultInputModes: ["text"],
          defaultOutputModes: ["text"],
          skills: [],
        },
      },
      spentSoFar: 0,
      now: NOW,
    });
    expect(r2.verdict).toBe("BLOCK");
    expect(r2.code).toBe("SELLER_NOT_VERIFIED");
    expect(r2.seller.issues[0]).toContain("RPC 503");
  });
});

describe("verifyPassportChain & verifyAnchorPayload (browser-safe)", () => {
  it("verifies an intact AuditChain and detects tampering", async () => {
    const chain = new AuditChain({ clock: () => NOW });
    chain.append("p-1", "policy.allowed", { code: "ALLOWED", amount: 8 * USDC, asset: "USDC" });
    chain.append("p-1", "purchase.completed", { state: "completed" });
    const events: AuditEvent[] = chain.events();
    const head = chain.head();

    expect(await verifyPassportChain({ eventChainHead: head, eventCount: events.length }, events)).toEqual({
      ok: true,
      head,
      eventCount: 2,
    });
    expect(verifyAnchorPayload(`TC1:${head}`, head)).toBe(true);
    expect(verifyAnchorPayload(`TC1:${"0".repeat(64)}`, head)).toBe(false);

    const tampered = events.map((e, i) => (i === 0 ? { ...e, payload: { ...e.payload, amount: 1 } } : e));
    const bad = await verifyPassportChain({ eventChainHead: head, eventCount: events.length }, tampered);
    expect(bad.ok).toBe(false);
    expect(bad.error).toContain("tampered");
  });
});
