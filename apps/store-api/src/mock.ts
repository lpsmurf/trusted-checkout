import type { RequestHandler } from "express";
import type { AgentRef } from "@trusted-checkout/shared";
import type { BadgeChecker } from "@trusted-checkout/registry";
import type { PresentationVerifier } from "@trusted-checkout/identity";
import type { SettlementEvent } from "@trusted-checkout/payments";
import { createHash, randomBytes } from "node:crypto";

/**
 * MOCK_MODE=1: same app, same gates, same spend log, but the three chain-facing
 * dependencies are simulated. Used for local development and as a recording fallback.
 * Never enabled on a deployment that claims to be on testnet.
 */
export const MOCK_BADGES: Record<string, Partial<AgentRef>> = {
  "demo-agent": { valid: true, status: "Active", cardHashMatches: true },
  "demo-revoked": { valid: false, status: "Revoked", cardHashMatches: true, issues: ["agent status is Revoked"] },
  "demo-tampered": { valid: false, status: "Active", cardHashMatches: false, issues: ["agent card hash does not match on-chain metadata_hash"] }
};

export const mockBadges: BadgeChecker = {
  async check(badge) {
    const a = MOCK_BADGES[badge] ?? { valid: false, status: null, cardHashMatches: false, badgePresent: false, issues: ["agent not found in registry"] };
    return { badge, network: "testnet", tokenId: 1, ownerAccount: "mock-owner", agentUri: null, badgePresent: true, issues: [], ...a } as AgentRef;
  }
};

/** Accepts {"mock":true,"challenge":...,"adult":bool,"sanctioned":bool}. */
export const mockVerifier: PresentationVerifier = {
  async verify(json, challenge) {
    const hash = createHash("sha256").update(json).digest("hex");
    let p: any;
    try { p = JSON.parse(json); } catch { return { ok: false, reason: "proof_invalid", presentationHash: hash }; }
    if (!p.mock || p.challenge !== challenge) return { ok: false, reason: "proof_invalid", presentationHash: hash };
    if (p.adult === false || p.sanctioned === true) return { ok: false, reason: "statement not satisfied", presentationHash: hash };
    return { ok: true, presentationHash: hash, accounts: ["mock-owner"] };
  }
};

/** Simulated x402: 402 with requirements, then accepts a base64 JSON payment {payload:{sender,nonce}}. */
export const mockPaywall = (priceFor: (id: string) => string | null, onSettled: (e: SettlementEvent) => Promise<void>): RequestHandler =>
  async (req, res, next) => {
    const h = req.header("payment-signature") ?? req.header("x-payment");
    const amount = priceFor(String(req.params.productId));
    if (!h) {
      res.status(402).json({ x402Version: 2, error: "payment required", accepts: [{ scheme: "exact", network: "ccd:mock", amount, asset: "MOCK", extra: { sponsored: true } }] });
      return;
    }
    let p: any;
    try { p = JSON.parse(Buffer.from(h, "base64").toString()); } catch { res.status(402).json({ error: "payment_invalid" }); return; }
    const txHash = "mock" + randomBytes(30).toString("hex");
    res.setHeader("payment-response", Buffer.from(JSON.stringify({ success: true, transaction: txHash, network: "ccd:mock" })).toString("base64"));
    res.on("finish", () => { if (res.statusCode < 300) void onSettled({ payer: p.payload.sender, nonce: String(p.payload.nonce), txHash, success: true }); });
    next();
  };

export const mockPaymentHeader = (sender: string, nonce: number) =>
  Buffer.from(JSON.stringify({ payload: { sender, nonce, signedTransaction: { header: { sender, nonce } } } })).toString("base64");
