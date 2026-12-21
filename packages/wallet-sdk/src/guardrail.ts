import type {
  AgentCard,
  IntegrationMode,
  Mandate,
  PolicyCode,
  Quote,
  SellerVerification,
  SellerVerifier,
} from "@trusted-checkout/shared";
import { remainingBudget } from "@trusted-checkout/mandates";
import { evaluate, formatMoney } from "@trusted-checkout/policy-engine";
import { createChallenge } from "@trusted-checkout/settlement";

export type GuardrailVerdict = "ALLOW" | "ESCALATE" | "BLOCK";

export interface GuardrailEscalation {
  approvalId: string;
  blinkUrl: string;
  expiresAt: string;
}

export interface GuardrailResult {
  verdict: GuardrailVerdict;
  code: PolicyCode;
  reason: string;
  policyVersion: string;
  challengeHash: string | null;
  seller: {
    agentId: string;
    verified: boolean;
    source: string;
    mode: IntegrationMode;
    issues: string[];
  };
  budget: {
    asset: string;
    decimals: number;
    amount: number;
    amountFormatted: string;
    remainingBefore: number;
    remainingAfter: number;
  };
  escalation?: GuardrailEscalation;
}

export interface GuardrailRequest {
  purchaseId: string;
  idempotencyKey: string;
  mandate: Mandate;
  quote: Quote;
  originalQuote?: Quote | null;
  /** Pre-computed seller verification, OR pass `sellerVerifier` + `seller` to verify live (fails closed on error). */
  verification?: SellerVerification;
  sellerVerifier?: SellerVerifier;
  seller?: { agentId: string; card: AgentCard; badge?: string | null };
  spentSoFar: number;
  now: Date;
  seenKeys?: ReadonlySet<string>;
  humanApproved?: boolean;
  /** Optional base URL for Solana Action / Blink escalation links, e.g. "https://trusted-checkout-store.vercel.app". */
  actionBaseUrl?: string;
  /** Optional deterministic approvalId generator (defaults to `appr-<challengeHashPrefix>`). */
  approvalId?: string;
}

async function resolveVerification(req: GuardrailRequest): Promise<SellerVerification> {
  if (req.verification) return req.verification;
  if (req.sellerVerifier && req.seller) {
    try {
      return await req.sellerVerifier.verify(req.seller);
    } catch (e) {
      // Fail closed (Principle VIII / Trust Boundaries): verifier outage = unverified.
      return {
        sellerAgentId: req.seller.agentId,
        verified: false,
        mode: req.sellerVerifier.mode,
        source: "verifier_error",
        issues: [`seller verification failed: ${(e as Error).message}`],
      };
    }
  }
  return {
    sellerAgentId: req.quote.sellerAgentId,
    verified: false,
    mode: "SIMULATED",
    source: "missing_verifier",
    issues: ["no seller verification or verifier provided"],
  };
}

function safeChallengeHash(req: GuardrailRequest): string | null {
  try {
    return createChallenge(req.purchaseId, req.quote, req.idempotencyKey).challengeHash;
  } catch {
    return null;
  }
}

function safeRemaining(mandate: Mandate, spent: number): number {
  if (!Number.isSafeInteger(mandate.totalBudget) || mandate.totalBudget < 0) return 0;
  if (!Number.isSafeInteger(spent) || spent < 0) return 0;
  return remainingBudget(mandate, spent);
}

/**
 * Pre-sign wallet guardrail for Phantom, Solflare, and Wallet Standard wallets.
 * Evaluates a signed mandate, seller verification, quote drift, and budget limits
 * and returns a deterministic, zero-PII verdict suitable for wallet confirmation screens.
 */
export async function evaluateAgentCheckout(req: GuardrailRequest): Promise<GuardrailResult> {
  const verification = await resolveVerification(req);
  const decision = evaluate({
    mandate: req.mandate,
    quote: req.quote,
    originalQuote: req.originalQuote ?? null,
    verification,
    spentSoFar: req.spentSoFar,
    now: req.now,
    idempotencyKey: req.idempotencyKey,
    seenKeys: req.seenKeys ?? new Set(),
    humanApproved: req.humanApproved ?? false,
  });

  const verdict: GuardrailVerdict = decision.allowed ? "ALLOW" : decision.escalate ? "ESCALATE" : "BLOCK";
  const challengeHash = verdict === "BLOCK" ? null : safeChallengeHash(req);
  const remainingBefore = safeRemaining(req.mandate, req.spentSoFar);
  const amount = Number.isSafeInteger(req.quote.price.amount) && req.quote.price.amount > 0 ? req.quote.price.amount : 0;
  const remainingAfter = verdict === "BLOCK" ? remainingBefore : Math.max(0, remainingBefore - amount);
  const decimals = Number.isSafeInteger(req.quote.price.decimals) && req.quote.price.decimals >= 0 ? req.quote.price.decimals : 0;

  const result: GuardrailResult = {
    verdict,
    code: decision.code,
    reason: decision.reason,
    policyVersion: decision.policyVersion,
    challengeHash,
    seller: {
      agentId: verification.sellerAgentId,
      verified: verification.verified,
      source: verification.source,
      mode: verification.mode,
      issues: [...verification.issues],
    },
    budget: {
      asset: req.quote.price.asset,
      decimals,
      amount,
      amountFormatted: formatMoney(amount, decimals, req.quote.price.asset),
      remainingBefore,
      remainingAfter,
    },
  };

  if (verdict === "ESCALATE" && challengeHash) {
    const approvalId = req.approvalId ?? `appr-${challengeHash.slice(0, 16)}`;
    const base = (req.actionBaseUrl ?? "https://trusted-checkout-store.vercel.app").replace(/\/+$/, "");
    result.escalation = {
      approvalId,
      blinkUrl: `solana-action:${base}/api/actions/approve/${encodeURIComponent(approvalId)}`,
      expiresAt: req.quote.expiresAt,
    };
  }

  return result;
}
