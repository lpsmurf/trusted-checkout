import { failure, moneyOf, type PaymentChallenge, type PaymentOutcome, type SettlementAdapter } from "./challenge.js";

/**
 * SIMULATED settlement: nothing touches a chain. Deterministic: the same challenge always
 * yields the same `reference` ("sim-pay-" + first 16 hex of the challenge hash).
 * txHash and explorerUrl are always null and verifiedOnChain is always false.
 */
export class SimulatedSettlement implements SettlementAdapter {
  readonly mode = "SIMULATED" as const;

  async pay(ch: PaymentChallenge, _now: Date): Promise<PaymentOutcome> {
    if (!/^[0-9a-f]{64}$/.test(ch.challengeHash)) return failure(ch, this.mode, "BAD_CHALLENGE_HASH");
    return {
      ok: true,
      mode: this.mode,
      purchaseId: ch.purchaseId,
      amount: moneyOf(ch),
      payTo: ch.payTo,
      txHash: null,
      explorerUrl: null,
      verifiedOnChain: false,
      providerReceipt: null,
      reference: simulatedReference(ch)
    };
  }
}

export const simulatedReference = (ch: PaymentChallenge) => `sim-pay-${ch.challengeHash.slice(0, 16)}`;
