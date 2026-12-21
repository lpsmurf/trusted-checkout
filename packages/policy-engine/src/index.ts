import type { AuditSink, Mandate, PolicyCode, PolicyDecision, Quote, SellerVerification } from "@trusted-checkout/shared";
// Cross-workspace relative import: policy-engine has no linked dependency on @trusted-checkout/mandates.
import { validateMandate, mandateStatus, verifyMandateSignature } from "@trusted-checkout/mandates";

export const POLICY_VERSION = "tc-policy/1.0.0";

export interface PolicyInput {
  mandate: Mandate;
  quote: Quote;
  verification: SellerVerification;
  /** minor units already spent under this mandate */
  spentSoFar: number;
  /** the first quote, when `quote` is a re-confirmed one */
  originalQuote?: Quote | null;
  now: Date;
  idempotencyKey: string;
  seenKeys: ReadonlySet<string>;
  humanApproved?: boolean;
}

/** Format integer minor units as a major-unit string using only integer/string math. */
export function formatMoney(amount: number, decimals: number, asset: string): string {
  if (!Number.isSafeInteger(amount)) throw new RangeError("formatMoney: amount must be a safe integer");
  if (!Number.isSafeInteger(decimals) || decimals < 0) throw new RangeError("formatMoney: decimals must be a non-negative integer");
  const neg = amount < 0;
  const digits = String(Math.abs(amount)).padStart(decimals + 1, "0");
  const whole = digits.slice(0, digits.length - decimals);
  let frac = digits.slice(digits.length - decimals);
  // keep at least 2 fraction digits, drop trailing zeros beyond that
  while (frac.length > 2 && frac.endsWith("0")) frac = frac.slice(0, -1);
  return `${neg ? "-" : ""}${whole}${frac ? "." + frac : ""} ${asset}`;
}

/** True when `amount` is above the mandate's human-approval threshold, whatever the final decision was. */
export function humanApprovalRequired(mandate: Pick<Mandate, "humanApprovalAbove">, amount: number): boolean {
  return amount > mandate.humanApprovalAbove;
}

const decide = (code: PolicyCode, reason: string, allowed = false, escalate = false): PolicyDecision => ({
  allowed,
  escalate,
  code,
  reason,
  policyVersion: POLICY_VERSION,
});

/** Pure policy evaluation. First failing check wins. */
export function evaluate(input: PolicyInput): PolicyDecision {
  const { quote, verification, spentSoFar, originalQuote, now, idempotencyKey, seenKeys, humanApproved } = input;

  const v = validateMandate(input.mandate);
  if (!v.ok) return decide("MANDATE_INVALID", `Mandate is invalid: ${v.errors.join("; ")}.`);
  const m = v.mandate;
  const fmt = (a: number) => formatMoney(a, m.decimals, m.asset);

  const status = mandateStatus(m, now);
  if (status === "revoked") return decide("MANDATE_REVOKED", `Mandate ${m.id} has been revoked by the principal.`);
  if (status === "expired") return decide("MANDATE_EXPIRED", `Mandate ${m.id} expired at ${m.expiresAt}.`);
  if (status === "not_yet_valid") return decide("MANDATE_EXPIRED", `Mandate ${m.id} is not yet valid (valid from ${m.issuedAt}).`);

  if (m.signature) {
    const sigCheck = verifyMandateSignature(m);
    if (!sigCheck.ok) return decide("MANDATE_INVALID", `Mandate signature is invalid: ${sigCheck.reason}.`);
  }

  if (seenKeys.has(idempotencyKey))
    return decide("DUPLICATE_REQUEST", `Idempotency key ${idempotencyKey} was already used; refusing a replayed purchase.`);

  const price = quote.price;
  if (price.asset !== m.asset || price.decimals !== m.decimals)
    return decide("ASSET_MISMATCH", `Quote is priced in ${price.asset} (${price.decimals} decimals) but the mandate only allows ${m.asset} (${m.decimals} decimals).`);
  if (!Number.isSafeInteger(price.amount) || price.amount <= 0)
    return decide("ASSET_MISMATCH", `Quote amount must be a positive integer of minor units, got ${String(price.amount)}.`);
  if (!Number.isSafeInteger(spentSoFar) || spentSoFar < 0)
    return decide("OVER_TOTAL_BUDGET", `Amount already spent is unknown or invalid (${String(spentSoFar)}); refusing rather than guessing the remaining budget.`);

  if (!m.allowedCategories.includes(quote.category))
    return decide("CATEGORY_NOT_ALLOWED", `Category "${quote.category}" is not allowed by the mandate (allowed: ${m.allowedCategories.join(", ")}).`);

  if (m.requireVerifiedSeller && !verification.verified) {
    const issues = verification.issues.length ? ` Issues: ${verification.issues.join("; ")}.` : "";
    return decide("SELLER_NOT_VERIFIED", `Seller ${quote.sellerAgentId} is not verified (${verification.mode}, ${verification.source}) and the mandate requires a verified seller.${issues}`);
  }

  const qExp = Date.parse(quote.expiresAt);
  if (Number.isNaN(qExp) || qExp <= now.getTime())
    return decide("QUOTE_EXPIRED", `Quote ${quote.quoteId} expired at ${quote.expiresAt}.`);

  if (originalQuote && price.amount > originalQuote.price.amount && !m.allowQuoteIncrease)
    return decide("QUOTE_INCREASED", `Final price ${fmt(price.amount)} is higher than the original quote ${fmt(originalQuote.price.amount)} (+${fmt(price.amount - originalQuote.price.amount)}) and the mandate does not allow quote increases.`);

  if (price.amount > m.maxPerPurchase)
    return decide("OVER_PER_PURCHASE_LIMIT", `Price ${fmt(price.amount)} exceeds the per-purchase limit of ${fmt(m.maxPerPurchase)}.`);

  if (spentSoFar + price.amount > m.totalBudget)
    return decide("OVER_TOTAL_BUDGET", `Price ${fmt(price.amount)} plus ${fmt(spentSoFar)} already spent exceeds the total budget of ${fmt(m.totalBudget)} (remaining ${fmt(Math.max(0, m.totalBudget - spentSoFar))}).`);

  if (humanApprovalRequired(m, price.amount) && !humanApproved)
    return decide("HUMAN_APPROVAL_REQUIRED", `Price ${fmt(price.amount)} is above the human-approval threshold of ${fmt(m.humanApprovalAbove)}; waiting for the principal to approve.`, false, true);

  const approved = humanApprovalRequired(m, price.amount) ? " (approved by the principal)" : "";
  return decide("ALLOWED", `Allowed: ${fmt(price.amount)} for ${quote.category} from a ${verification.verified ? "verified" : "unverified"} seller, within the per-purchase limit of ${fmt(m.maxPerPurchase)} and remaining budget of ${fmt(m.totalBudget - spentSoFar)}${approved}.`, true);
}

export type PolicyEventType = "policy.allowed" | "policy.refused" | "policy.escalated";

/** Wraps `evaluate` and writes exactly one audit event per check. */
export class PolicyFirewall {
  private readonly audit: AuditSink;
  constructor(opts: { audit: AuditSink }) {
    this.audit = opts.audit;
  }

  check(purchaseId: string, input: PolicyInput): PolicyDecision {
    const decision = evaluate(input);
    const type: PolicyEventType = decision.allowed ? "policy.allowed" : decision.escalate ? "policy.escalated" : "policy.refused";
    // Only structured, non-PII fields. Never the free-text "want" or principal data.
    this.audit.append(purchaseId, type, {
      code: decision.code,
      reason: decision.reason,
      sellerAgentId: input.quote.sellerAgentId,
      quoteId: input.quote.quoteId,
      amount: input.quote.price.amount,
      asset: input.quote.price.asset,
      policyVersion: decision.policyVersion,
      // evidence for who approved: above the threshold an ALLOWED decision means the principal approved
      humanApprovalRequired: humanApprovalRequired(input.mandate, input.quote.price.amount),
      humanApproved: input.humanApproved === true,
    });
    return decision;
  }
}
