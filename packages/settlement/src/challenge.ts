import { hashCanonical, type IntegrationMode, type Quote, type SettlementResult } from "@trusted-checkout/shared";

/**
 * What the buyer agent is about to pay, bound into one hash: recipient, amount, asset,
 * purchase id, quote id/expiry and idempotency key. Any change to any field changes
 * `challengeHash`, so a stored settlement can never be replayed for a different payment.
 */
export interface PaymentChallenge {
  purchaseId: string;
  quoteId: string;
  /** product being bought (the store's /orders/:productId path) */
  productId: string;
  payTo: string;
  /** integer minor units */
  amount: number;
  asset: string;
  decimals: number;
  /** ISO 8601 */
  quoteExpiresAt: string;
  idempotencyKey: string;
  challengeHash: string;
}

export type ChallengeFields = Omit<PaymentChallenge, "challengeHash">;

export const challengeHashOf = (f: ChallengeFields): string =>
  hashCanonical({
    purchaseId: f.purchaseId,
    quoteId: f.quoteId,
    productId: f.productId,
    payTo: f.payTo,
    amount: f.amount,
    asset: f.asset,
    decimals: f.decimals,
    quoteExpiresAt: f.quoteExpiresAt,
    idempotencyKey: f.idempotencyKey
  });

export function createChallenge(purchaseId: string, quote: Quote, idempotencyKey: string): PaymentChallenge {
  if (!purchaseId) throw new Error("createChallenge: purchaseId required");
  if (!idempotencyKey) throw new Error("createChallenge: idempotencyKey required");
  if (!quote.payTo) throw new Error("createChallenge: quote has no payTo");
  if (!Number.isSafeInteger(quote.price.amount) || quote.price.amount <= 0) {
    throw new Error(`createChallenge: amount must be a positive integer of minor units, got ${quote.price.amount}`);
  }
  if (Number.isNaN(Date.parse(quote.expiresAt))) throw new Error("createChallenge: quote.expiresAt is not a date");
  const fields: ChallengeFields = {
    purchaseId,
    quoteId: quote.quoteId,
    productId: quote.productId,
    payTo: quote.payTo,
    amount: quote.price.amount,
    asset: quote.price.asset,
    decimals: quote.price.decimals,
    quoteExpiresAt: quote.expiresAt,
    idempotencyKey
  };
  return { ...fields, challengeHash: challengeHashOf(fields) };
}

/** True when the challenge's hash still matches its fields. */
export const challengeIntact = (ch: PaymentChallenge): boolean => {
  const { challengeHash, ...fields } = ch;
  return challengeHashOf(fields) === challengeHash;
};

/** SettlementResult plus adapter extras. Shape of SettlementResult is unchanged. */
export type PaymentOutcome = SettlementResult & {
  /** seller-side receipt, e.g. the store's fulfilmentCode (REAL) */
  providerReceipt?: string | null;
  /** local reference for SIMULATED payments ("sim-pay-..."); never a tx hash */
  reference?: string | null;
  /** human-readable explanation of a failure, e.g. what the store asked vs the challenge */
  detail?: string;
};

export interface SettlementAdapter {
  readonly mode: IntegrationMode;
  pay(ch: PaymentChallenge, now: Date): Promise<PaymentOutcome>;
}

export const moneyOf = (ch: PaymentChallenge) => ({ amount: ch.amount, asset: ch.asset, decimals: ch.decimals });

export function failure(ch: PaymentChallenge, mode: IntegrationMode, error: string, extra: Partial<PaymentOutcome> = {}): PaymentOutcome {
  return {
    ok: false,
    mode,
    purchaseId: ch.purchaseId,
    amount: moneyOf(ch),
    payTo: ch.payTo,
    txHash: null,
    explorerUrl: null,
    verifiedOnChain: false,
    error,
    ...extra
  };
}
