import type { AuditSink, PurchaseState } from "@trusted-checkout/shared";

/**
 * Conditional settlement workflow for a single purchase.
 *
 * This is NOT escrow: funds are not held by a third party or a contract. Payment goes
 * straight to the seller once the policy gate approves; this state machine only records
 * (in the hash-linked audit log) which step happened, enforces the allowed order of steps,
 * and routes failed deliveries to a manual refund path.
 */
export const TRANSITIONS: Readonly<Record<PurchaseState, readonly PurchaseState[]>> = {
  requested: ["approved", "blocked"],
  approved: ["payment_pending"],
  payment_pending: ["paid", "payment_failed"],
  paid: ["delivered", "delivery_failed", "refund_pending"],
  delivery_failed: ["refund_pending"],
  refund_pending: ["refunded"],
  delivered: ["completed"],
  completed: [],
  blocked: [],
  payment_failed: [],
  refunded: []
};

export const isTerminal = (s: PurchaseState): boolean => TRANSITIONS[s].length === 0;
export const canTransition = (from: PurchaseState, to: PurchaseState): boolean => TRANSITIONS[from].includes(to);

export class InvalidTransitionError extends Error {
  constructor(readonly from: PurchaseState, readonly to: PurchaseState) {
    super(`Invalid purchase state transition ${from} -> ${to}`);
    this.name = "InvalidTransitionError";
  }
}

export class PurchaseStateMachine {
  private current: PurchaseState;
  private readonly trail: PurchaseState[];

  constructor(readonly purchaseId: string, private readonly audit: AuditSink, initial: PurchaseState = "requested") {
    this.current = initial;
    this.trail = [initial];
  }

  get state(): PurchaseState {
    return this.current;
  }

  /** States visited, starting with the initial state. */
  get history(): PurchaseState[] {
    return [...this.trail];
  }

  /** Moves to `to`, appending audit event `state.<to>` with payload {from, to, ...payload}. Invalid moves throw and log nothing. */
  transition(to: PurchaseState, payload: Record<string, unknown> = {}): PurchaseState {
    const from = this.current;
    if (!canTransition(from, to)) throw new InvalidTransitionError(from, to);
    // append first: if the audit sink refuses the payload the state does not change
    this.audit.append(this.purchaseId, `state.${to}`, { ...payload, from, to });
    this.current = to;
    this.trail.push(to);
    return to;
  }
}
