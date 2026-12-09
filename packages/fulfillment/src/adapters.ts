import { canonicalJson, sha256 } from "@trusted-checkout/shared";
import type { IntegrationMode, Quote } from "@trusted-checkout/shared";
import { InvalidTransitionError, type PurchaseStateMachine } from "./state-machine.js";

export interface FulfilmentInput {
  purchaseId: string;
  quote: Quote;
  paymentTxHash: string | null;
  providerReceipt?: string | null;
}

export interface FulfilmentResult {
  ok: boolean;
  mode: IntegrationMode;
  evidenceHash: string;
  reference: string;
  /** e.g. the eSIM activation code. Returned to the caller ONLY; never log or audit it. */
  secret?: string;
  error?: string;
}

export interface FulfilmentAdapter {
  mode: IntegrationMode;
  deliver(input: FulfilmentInput): Promise<FulfilmentResult>;
}

/** sha256(canonicalJson({purchaseId, quoteId, paymentTxHash, reference, secretHash})); secretHash is null when nothing was delivered. */
export function deliveryEvidenceHash(input: FulfilmentInput, reference: string, secret: string | null): string {
  return sha256(canonicalJson({
    purchaseId: input.purchaseId,
    quoteId: input.quote.quoteId,
    paymentTxHash: input.paymentTxHash,
    reference,
    secretHash: secret === null ? null : sha256(secret)
  }));
}

/** Local deterministic eSIM delivery (mode SIMULATED). */
export class SimulatedFulfilment implements FulfilmentAdapter {
  readonly mode = "SIMULATED" as const;
  private readonly failFor: Set<string>;

  constructor(opts: { failFor?: Set<string> } = {}) {
    this.failFor = opts.failFor ?? new Set();
  }

  async deliver(input: FulfilmentInput): Promise<FulfilmentResult> {
    const h = sha256(input.purchaseId + input.quote.quoteId).toUpperCase();
    const reference = `sim-order-${h.slice(0, 8).toLowerCase()}`;
    if (this.failFor.has(input.quote.sellerAgentId)) {
      return { ok: false, mode: this.mode, reference, evidenceHash: deliveryEvidenceHash(input, reference, null), error: "Simulated delivery failure" };
    }
    const secret = `SIM-ESIM-${h.slice(8, 12)}-${h.slice(12, 16)}`;
    return { ok: true, mode: this.mode, reference, secret, evidenceHash: deliveryEvidenceHash(input, reference, secret) };
  }
}

/**
 * Wraps a fulfilment code that our own testnet store already returned (mode REAL).
 * The code itself (e.g. "TESTNET-ESIM-1A2B3C4D") is a testnet mock code issued by our own
 * store, not a real carrier eSIM; the delivery event itself is real store output.
 */
export class StoreReceiptFulfilment implements FulfilmentAdapter {
  readonly mode = "REAL" as const;

  async deliver(input: FulfilmentInput): Promise<FulfilmentResult> {
    const receipt = input.providerReceipt;
    if (!receipt) {
      const reference = "no-store-receipt";
      return { ok: false, mode: this.mode, reference, evidenceHash: deliveryEvidenceHash(input, reference, null), error: "Store returned no fulfilment receipt" };
    }
    const dash = receipt.lastIndexOf("-");
    const reference = dash > 0 ? receipt.slice(0, dash) : "store-receipt";
    return { ok: true, mode: this.mode, reference, secret: receipt, evidenceHash: deliveryEvidenceHash(input, reference, receipt) };
  }
}

/**
 * Runs delivery for a PAID purchase and records the outcome.
 * ok → delivered (evidenceHash, mode) → completed.
 * failure → delivery_failed → refund_pending. A paid operation is never retried automatically;
 * the refund must be handled manually. The secret is never written to the audit log.
 * Pass `completedPayload` to add fields to state.completed (reputation needs sellerAgentId and amount;
 * they default to quote.sellerAgentId and quote.price.amount).
 */
export async function deliverProtected(
  sm: PurchaseStateMachine,
  adapter: FulfilmentAdapter,
  input: FulfilmentInput,
  completedPayload: Record<string, unknown> = {}
): Promise<FulfilmentResult> {
  if (sm.state !== "paid") throw new InvalidTransitionError(sm.state, "delivered");
  let result: FulfilmentResult;
  try {
    result = await adapter.deliver(input);
  } catch (err) {
    const reference = "adapter-error";
    result = { ok: false, mode: adapter.mode, reference, evidenceHash: deliveryEvidenceHash(input, reference, null), error: (err as Error).message ?? String(err) };
  }
  const common = { sellerAgentId: input.quote.sellerAgentId, quoteId: input.quote.quoteId, evidenceHash: result.evidenceHash, mode: result.mode, reference: result.reference };
  if (result.ok) {
    sm.transition("delivered", common);
    sm.transition("completed", {
      sellerAgentId: input.quote.sellerAgentId,
      amount: input.quote.price.amount,
      asset: input.quote.price.asset,
      evidenceHash: result.evidenceHash,
      ...completedPayload
    });
  } else {
    sm.transition("delivery_failed", { ...common, error: result.error ?? "delivery failed" });
    sm.transition("refund_pending", {
      sellerAgentId: input.quote.sellerAgentId,
      amount: input.quote.price.amount,
      asset: input.quote.price.asset,
      refund: "manual",
      note: "Payment was made but delivery failed; refund must be handled manually. Paid operations are not retried automatically."
    });
  }
  return result;
}
