import { hashCanonical } from "@trusted-checkout/shared";
import type {
  AgentCard, AuditSink, Mandate, PolicyCode, PolicyDecision, ProviderEvaluation, PurchaseRequest, Quote, RouteResult, SellerAgent, SellerVerification, SellerVerifier,
} from "@trusted-checkout/shared";
// Cross-workspace relative import: trust-router has no linked dependency on @trusted-checkout/policy-engine.
import { PolicyFirewall, POLICY_VERSION, formatMoney, type PolicyInput } from "@trusted-checkout/policy-engine";

export * from "./local-verifier.js";
export * from "./demo-sellers.js";

export type PolicyCheck = PolicyFirewall | ((input: PolicyInput) => PolicyDecision);

export interface RouteInput {
  mandate: Mandate;
  request: PurchaseRequest;
  sellers: readonly SellerAgent[];
  verifier: SellerVerifier;
  /** a PolicyFirewall (audits each check) or a bare evaluate function */
  firewall: PolicyCheck;
  spentSoFar: number;
  now: Date;
  /** idempotency keys of purchases that already completed */
  seenKeys: ReadonlySet<string>;
  audit: AuditSink;
  humanApproved?: boolean;
}

const refusal = (code: PolicyCode, reason: string): PolicyDecision => ({ allowed: false, escalate: false, code, reason, policyVersion: POLICY_VERSION });

/**
 * Discover → verify → quote → policy preflight → confirm → policy on the final quote, for every seller,
 * then pick the cheapest non-refused provider. Deterministic: sellers are processed by agentId.
 */
export async function route(input: RouteInput): Promise<RouteResult> {
  const { mandate, request, verifier, firewall, spentSoFar, now, seenKeys, audit, humanApproved } = input;
  const pid = request.purchaseId;
  const runPolicy = (p: PolicyInput) => (typeof firewall === "function" ? firewall(p) : firewall.check(pid, p));
  const isReplay = seenKeys.has(request.idempotencyKey);
  const sellers = [...input.sellers].sort((a, b) => (a.agentId < b.agentId ? -1 : a.agentId > b.agentId ? 1 : 0));
  const considered: ProviderEvaluation[] = [];

  for (const seller of sellers) {
    const sid = seller.agentId;
    audit.append(pid, "router.discovered", { sellerAgentId: sid, sellerName: seller.name, category: request.category });

    // Verify a frozen copy and take the payee only from it: the seller object cannot swap its card after verification.
    const card = structuredClone(seller.card);
    const verification = await verifier.verify({ agentId: sid, card: structuredClone(card), badge: seller.badge ?? null });
    audit.append(pid, verification.verified ? "seller.verified" : "seller.unverified", {
      sellerAgentId: sid, mode: verification.mode, source: verification.source, badge: verification.badge ?? null,
      registry: verification.registry ?? null, cardHash: verification.cardHash ?? null, issues: verification.issues,
    });

    const evalBase = { sellerAgentId: sid, sellerName: seller.name, verification };
    const reject = (decision: PolicyDecision, originalQuote: Quote | null, finalQuote: Quote | null, stage: string): void => {
      const rejectionReason = `${decision.code}: ${decision.reason}`;
      considered.push({ ...evalBase, originalQuote, finalQuote, decision, rejected: true, rejectionReason });
      audit.append(pid, "router.rejected", { sellerAgentId: sid, stage, code: decision.code, reason: decision.reason, quoteId: finalQuote?.quoteId ?? originalQuote?.quoteId ?? null });
    };

    if (isReplay) {
      reject(refusal("DUPLICATE_REQUEST", `Idempotency key ${request.idempotencyKey} belongs to a completed purchase; refusing a replay.`), null, null, "replay");
      continue;
    }

    const original = await seller.quote(request, now);
    if (!original) {
      const offers = seller.card["x-trusted-checkout"]?.categories ?? [];
      const decision = !offers.includes(request.category) || !mandate.allowedCategories.includes(request.category)
        ? refusal("CATEGORY_NOT_ALLOWED", `NO_QUOTE: ${seller.name} does not quote for category "${request.category}".`)
        : refusal("QUOTE_EXPIRED", `NO_QUOTE: ${seller.name} returned no valid quote.`);
      reject(decision, null, null, "quote");
      continue;
    }

    const payeeIssue = checkQuoteIdentity(sid, card, verification, original);
    if (payeeIssue) { reject(refusal("SELLER_NOT_VERIFIED", payeeIssue), original, null, "quote"); continue; }

    const policyBase = { mandate, verification, spentSoFar, now, seenKeys, humanApproved };
    const pre = runPolicy({ ...policyBase, quote: original, originalQuote: null, idempotencyKey: `${request.idempotencyKey}:${sid}:preflight` });
    if (!pre.allowed && !pre.escalate) { reject(pre, original, null, "preflight"); continue; }

    const final = await seller.confirm(original, now);
    const finalIssue = checkQuoteIdentity(sid, card, verification, final, original);
    if (finalIssue) { reject(refusal("SELLER_NOT_VERIFIED", finalIssue), original, final, "final"); continue; }

    const decision = runPolicy({ ...policyBase, quote: final, originalQuote: original, idempotencyKey: `${request.idempotencyKey}:${sid}:final` });
    if (!decision.allowed && !decision.escalate) {
      reject(decision, original, final, "final");
      if (decision.code === "QUOTE_INCREASED")
        audit.append(pid, "router.rerouted", { fromSellerAgentId: sid, code: decision.code, originalAmount: original.price.amount, finalAmount: final.price.amount, asset: final.price.asset });
      continue;
    }
    considered.push({ ...evalBase, originalQuote: original, finalQuote: final, decision, rejected: false, rejectionReason: null });
  }

  const eligible = considered
    .filter((e) => !e.rejected && e.finalQuote)
    .sort((a, b) => a.finalQuote!.price.amount - b.finalQuote!.price.amount || (a.sellerAgentId < b.sellerAgentId ? -1 : a.sellerAgentId > b.sellerAgentId ? 1 : 0));
  const selected = eligible[0] ?? null;
  const refusedList = considered.filter((e) => e.rejected).map((e) => `${e.sellerName} (${e.decision.code})`);
  const refusedText = refusedList.length ? ` Refused: ${refusedList.join(", ")}.` : "";

  let selectionReason: string;
  if (selected) {
    const q = selected.finalQuote!;
    const price = formatMoney(q.price.amount, q.price.decimals, q.price.asset);
    const verifiedText = selected.verification.verified ? "verified" : "unverified";
    const policyText = selected.decision.escalate ? "within policy but needs human approval" : "within policy";
    selectionReason = `${selected.sellerName} selected: ${verifiedText}, ${price} ${policyText}; cheapest of ${eligible.length} eligible provider(s).${refusedText}`;
    audit.append(pid, "router.selected", {
      sellerAgentId: selected.sellerAgentId, quoteId: q.quoteId, amount: q.price.amount, asset: q.price.asset,
      code: selected.decision.code, escalate: selected.decision.escalate, eligible: eligible.length, considered: considered.length,
    });
  } else {
    selectionReason = `No provider selected: all ${considered.length} provider(s) refused.${refusedText}`;
    audit.append(pid, "router.no_provider", {
      considered: considered.length,
      refused: considered.map((e) => ({ sellerAgentId: e.sellerAgentId, code: e.decision.code })),
    });
  }
  return { considered, selected, selectionReason };
}

/**
 * The quote must come from this seller and pay the account declared in the card the verifier checked;
 * a confirm must not swap product or payee.
 */
function checkQuoteIdentity(sellerId: string, card: AgentCard, verification: SellerVerification, q: Quote, original?: Quote): string | null {
  if (q.sellerAgentId !== sellerId) return `Quote ${q.quoteId} claims seller ${q.sellerAgentId}, but came from ${sellerId}.`;
  // A verifier that reports a card hash must have checked exactly this card, or its verdict says nothing about this payee.
  if (verification.verified && verification.cardHash && verification.cardHash !== hashCanonical(card))
    return `Seller ${sellerId}'s verification covers card ${verification.cardHash}, not the card it presented; quote ${q.quoteId} cannot be bound to a verified payee.`;
  const cardPayTo = card["x-trusted-checkout"]?.payTo;
  // No declared payee means nothing to bind the quote to: refuse rather than pay wherever the quote says.
  if (!cardPayTo) return `Seller ${sellerId}'s agent card declares no payTo account; quote ${q.quoteId} cannot be bound to a payee.`;
  if (q.payTo !== cardPayTo) return `Quote ${q.quoteId} pays ${q.payTo}, not the account ${cardPayTo} declared in the verified agent card.`;
  if (original && (q.payTo !== original.payTo || q.productId !== original.productId || q.category !== original.category))
    return `Confirmed quote ${q.quoteId} changed payee, product or category compared with quote ${original.quoteId}.`;
  return null;
}
