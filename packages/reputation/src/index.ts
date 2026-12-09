import type { AuditEvent, ReputationOutcome, ReputationScore } from "@trusted-checkout/shared";

export const NEUTRAL_SCORE = 50;
export const WEIGHTS = {
  delivered: 10,
  delivery_failed: -15,
  dispute: -20,
  refund: -10,
  quote_drift: -15,
  blocked: -5
} as const satisfies Record<ReputationOutcome["kind"], number>;

const REVIEW_NOTE = "Self-reported reviews are not accepted.";
const MINUS = "−";

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const signed = (n: number) => (n >= 0 ? `+${n}` : `${MINUS}${-n}`);

/**
 * Pure, deterministic seller reputation computed ONLY from audit-backed outcomes.
 * score = clamp(50 + 10*delivered − 15*deliveryFailures − 20*disputes − 10*refunds − 15*quoteDrift − 5*blocked, 0, 100).
 */
export function computeReputation(sellerAgentId: string, outcomes: ReputationOutcome[]): ReputationScore {
  const mine = outcomes.filter((o) => o.sellerAgentId === sellerAgentId);
  const count = (k: ReputationOutcome["kind"]) => mine.filter((o) => o.kind === k).length;
  const delivered = count("delivered");
  const deliveryFailures = count("delivery_failed");
  const disputes = count("dispute");
  const refunds = count("refund");
  const quoteDrift = count("quote_drift");
  const blocked = count("blocked");
  const paidVolume = mine
    .filter((o) => o.kind === "delivered" && Number.isSafeInteger(o.amount) && (o.amount as number) > 0)
    .reduce((s, o) => s + (o.amount as number), 0);

  if (mine.length === 0) {
    return {
      sellerAgentId, score: NEUTRAL_SCORE, successfulDeliveries: 0, blockedAttempts: 0, refunds: 0, disputes: 0,
      quoteDriftEvents: 0, deliveryFailures: 0, paidVolume: 0, explanation: "No verified history yet."
    };
  }

  const raw = NEUTRAL_SCORE
    + WEIGHTS.delivered * delivered
    + WEIGHTS.delivery_failed * deliveryFailures
    + WEIGHTS.dispute * disputes
    + WEIGHTS.refund * refunds
    + WEIGHTS.quote_drift * quoteDrift
    + WEIGHTS.blocked * blocked;
  const score = Math.min(100, Math.max(0, Math.round(raw)));

  const parts: string[] = [];
  const add = (n: number, one: string, many: string, w: number) => {
    if (n > 0) parts.push(`${plural(n, one, many)} (${signed(n * w)})`);
  };
  add(delivered, "successful delivery", "successful deliveries", WEIGHTS.delivered);
  add(deliveryFailures, "delivery failure", "delivery failures", WEIGHTS.delivery_failed);
  add(disputes, "dispute", "disputes", WEIGHTS.dispute);
  add(refunds, "refund", "refunds", WEIGHTS.refund);
  add(quoteDrift, "quote drift", "quote drifts", WEIGHTS.quote_drift);
  add(blocked, "blocked attempt", "blocked attempts", WEIGHTS.blocked);
  const clampNote = score !== raw ? ` Score clamped to ${score}.` : "";

  return {
    sellerAgentId, score, successfulDeliveries: delivered, blockedAttempts: blocked, refunds, disputes,
    quoteDriftEvents: quoteDrift, deliveryFailures, paidVolume,
    explanation: `${parts.join(", ")}.${clampNote} ${REVIEW_NOTE}`
  };
}

const sellerOf = (p: Record<string, unknown>): string | null =>
  typeof p.sellerAgentId === "string" && p.sellerAgentId ? p.sellerAgentId : null;

/**
 * Derives reputation outcomes ONLY from audit events. Anything else (including any "review.*"
 * event) is ignored, so self-reported reviews can never move a score.
 *
 * Mapping:
 *   state.completed        → delivered  (payload MUST carry sellerAgentId and amount, integer minor units)
 *   router.rejected        → quote_drift if payload.code === "QUOTE_INCREASED", else blocked (payload.sellerAgentId required)
 *   state.delivery_failed  → delivery_failed
 *   state.refunded         → refund
 *   dispute.opened         → dispute
 * For state.delivery_failed / state.refunded / dispute.opened the seller is payload.sellerAgentId, or, if absent,
 * the last sellerAgentId seen in an earlier event of the same purchase. Events with no resolvable seller are skipped.
 */
export function outcomesFromEvents(events: AuditEvent[]): ReputationOutcome[] {
  const lastSeller = new Map<string, string>();
  const out: ReputationOutcome[] = [];
  for (const e of events) {
    if (e.type.startsWith("review.")) continue;
    const payload = (e.payload ?? {}) as Record<string, unknown>;
    const own = sellerOf(payload);
    const seller = own ?? lastSeller.get(e.purchaseId) ?? null;
    switch (e.type) {
      case "state.completed": {
        if (own) {
          const amount = Number.isSafeInteger(payload.amount) ? (payload.amount as number) : undefined;
          out.push(amount === undefined ? { sellerAgentId: own, kind: "delivered" } : { sellerAgentId: own, kind: "delivered", amount });
        }
        break;
      }
      case "router.rejected":
        if (own) out.push({ sellerAgentId: own, kind: payload.code === "QUOTE_INCREASED" ? "quote_drift" : "blocked" });
        break;
      case "state.delivery_failed":
        if (seller) out.push({ sellerAgentId: seller, kind: "delivery_failed" });
        break;
      case "state.refunded":
        if (seller) out.push({ sellerAgentId: seller, kind: "refund" });
        break;
      case "dispute.opened":
        if (seller) out.push({ sellerAgentId: seller, kind: "dispute" });
        break;
    }
    // a router.rejected seller is not the purchase's seller
    if (own && e.type !== "router.rejected") lastSeller.set(e.purchaseId, own);
  }
  return out;
}

/** Convenience: scores for every seller appearing in the outcomes, sorted by sellerAgentId. */
export function computeAllReputations(outcomes: ReputationOutcome[]): ReputationScore[] {
  return [...new Set(outcomes.map((o) => o.sellerAgentId))].sort().map((id) => computeReputation(id, outcomes));
}
