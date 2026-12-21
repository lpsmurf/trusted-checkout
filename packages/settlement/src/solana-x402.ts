import { solanaExplorerTx, type IntegrationMode } from "@trusted-checkout/shared";
import {
  challengeIntact,
  failure,
  moneyOf,
  type PaymentChallenge,
  type PaymentOutcome,
  type SettlementAdapter,
} from "./challenge.js";
import { SOLANA_DEVNET_NETWORK } from "./solana-anchor.js";

export interface SolanaX402Requirement {
  scheme: "exact";
  network: string;
  payTo: string;
  /** Atomic integer units as string */
  amount: string;
  /** SPL Mint address or symbol */
  asset: string;
  /** Optional fee-payer pubkey sponsoring SOL gas (Principle V). */
  feePayer?: string;
}

export interface SolanaX402Client {
  /** Requests HTTP 402 payment requirement from the store for a gated product. */
  fetchRequirement(ch: PaymentChallenge): Promise<SolanaX402Requirement>;
  /** Signs & submits the bound @x402/svm transfer (gas sponsored by facilitator/store). */
  settle(
    ch: PaymentChallenge,
    req: SolanaX402Requirement
  ): Promise<{
    signature: string;
    finalized: boolean;
    providerReceipt?: string | null;
  }>;
}

/**
 * REAL Solana x402 settlement adapter (`@x402/svm` exact scheme).
 * Verifies challenge integrity, expiry, recipient (`payTo`), exact integer amount, and network
 * before signing, and sets `verifiedOnChain: true` only when the Solana tx is finalized.
 */
export class SolanaX402Settlement implements SettlementAdapter {
  readonly mode: IntegrationMode = "REAL";
  private readonly expectedNetwork: string;
  private readonly cluster: "devnet" | "testnet" | "mainnet-beta";

  constructor(
    private readonly opts: {
      client: SolanaX402Client;
      expectedNetwork?: string;
      cluster?: "devnet" | "testnet" | "mainnet-beta";
    }
  ) {
    this.expectedNetwork = opts.expectedNetwork ?? SOLANA_DEVNET_NETWORK;
    this.cluster = opts.cluster ?? "devnet";
  }

  async pay(ch: PaymentChallenge, now: Date): Promise<PaymentOutcome> {
    if (!challengeIntact(ch)) {
      return failure(ch, "REAL", "challenge_tampered", { detail: "PaymentChallenge hash mismatch" });
    }
    if (Date.parse(ch.quoteExpiresAt) <= now.getTime()) {
      return failure(ch, "REAL", "quote_expired", { detail: `Quote expired at ${ch.quoteExpiresAt}` });
    }

    try {
      const req = await this.opts.client.fetchRequirement(ch);
      if (req.scheme !== "exact") {
        return failure(ch, "REAL", "unsupported_x402_scheme", { detail: `Expected exact, got ${String(req.scheme)}` });
      }
      if (req.network !== this.expectedNetwork) {
        return failure(ch, "REAL", "network_mismatch", {
          detail: `Expected ${this.expectedNetwork}, store asked ${req.network}`,
        });
      }
      if (req.payTo !== ch.payTo) {
        return failure(ch, "REAL", "payto_mismatch", {
          detail: `Store asked payTo=${req.payTo}, approved challenge payTo=${ch.payTo}`,
        });
      }
      if (req.amount !== String(ch.amount)) {
        return failure(ch, "REAL", "amount_mismatch", {
          detail: `Store asked amount=${req.amount}, approved challenge amount=${ch.amount}`,
        });
      }

      const settled = await this.opts.client.settle(ch, req);
      return {
        ok: settled.finalized,
        mode: "REAL",
        purchaseId: ch.purchaseId,
        amount: moneyOf(ch),
        payTo: ch.payTo,
        txHash: settled.signature,
        explorerUrl: solanaExplorerTx(settled.signature, this.cluster),
        verifiedOnChain: settled.finalized,
        providerReceipt: settled.providerReceipt ?? null,
        error: settled.finalized ? undefined : "solana_tx_not_finalized",
      };
    } catch (e) {
      return failure(ch, "REAL", "solana_x402_error", { detail: (e as Error).message });
    }
  }
}
