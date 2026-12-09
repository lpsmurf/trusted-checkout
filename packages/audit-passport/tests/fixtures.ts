import type { Mandate, Quote, RouteResult, SettlementResult } from "@trusted-checkout/shared";
import { hashCanonical } from "@trusted-checkout/shared";
import { AuditChain, sequentialIds } from "../src/index.js";

export const T0 = new Date("2026-12-09T10:00:00.000Z");
export const fixedClock = () => {
  let i = 0;
  return () => new Date(T0.getTime() + 1000 * i++);
};
export const newChain = (filePath?: string) => new AuditChain({ clock: fixedClock(), idGen: sequentialIds(), filePath });

export function sampleChain(): AuditChain {
  const c = newChain();
  c.append("p-1", "purchase.requested", { category: "esim", want: "Europe eSIM 5 GB" });
  c.append("p-1", "router.selected", { sellerAgentId: "seller-a", sellerName: "Seller A" });
  c.append("p-1", "state.approved", { from: "requested", to: "approved" });
  c.append("p-1", "state.payment_pending", { from: "approved", to: "payment_pending", amount: 1299 });
  return c;
}

export const mandate: Mandate = {
  id: "m-1", version: 1, principalRef: "ccd-account:abc",
  principalVerification: { method: "concordium-id-zk", statement: "age>=18", proofHash: "a".repeat(64), mode: "SIMULATED" },
  buyerAgentId: "buyer-1", asset: "EUR", decimals: 2, maxPerPurchase: 5000, totalBudget: 20000,
  allowedCategories: ["esim"], requireVerifiedSeller: true, allowQuoteIncrease: false, humanApprovalAbove: 10000,
  issuedAt: "2026-12-09T09:00:00.000Z", expiresAt: "2026-12-10T09:00:00.000Z", revoked: false
};
export const quote: Quote = {
  quoteId: "q-1", sellerAgentId: "seller-a", productId: "esim-eu-5gb", category: "esim", description: "EU 5GB",
  price: { amount: 1299, asset: "EUR", decimals: 2 }, payTo: "ccd-addr", expiresAt: "2026-12-09T10:15:00.000Z"
};
export const route: RouteResult = {
  considered: [
    {
      sellerAgentId: "seller-a", sellerName: "Seller A",
      verification: { sellerAgentId: "seller-a", verified: true, mode: "REAL", source: "hosted", issues: [] },
      originalQuote: quote, finalQuote: quote,
      decision: { allowed: true, escalate: false, code: "ALLOWED", reason: "ok", policyVersion: "v1" },
      rejected: false, rejectionReason: null
    },
    {
      sellerAgentId: "seller-b", sellerName: "Seller B",
      verification: { sellerAgentId: "seller-b", verified: false, mode: "SIMULATED", source: "fixture", issues: ["no badge"] },
      originalQuote: null, finalQuote: null,
      decision: { allowed: false, escalate: false, code: "SELLER_NOT_VERIFIED", reason: "not verified", policyVersion: "v1" },
      rejected: true, rejectionReason: "Seller is not verified"
    }
  ],
  selected: null as never,
  selectionReason: "cheapest verified"
};
route.selected = route.considered[0]!;
export const payment: SettlementResult = {
  ok: true, mode: "SIMULATED", purchaseId: "p-1", amount: quote.price, payTo: "ccd-addr",
  txHash: "b".repeat(64), explorerUrl: null, verifiedOnChain: false
};
export const mandateHash = hashCanonical(mandate);
