import {
  solanaExplorerTx,
  type AnchorResult,
  type ChainAnchor,
  type IntegrationMode,
} from "@trusted-checkout/shared";
import { ANCHOR_PREFIX, anchorBytes, retryTransient } from "./anchor.js";

/** Official SPL Memo Program v2 ID on Solana (devnet & mainnet-beta). */
export const SOLANA_MEMO_PROGRAM_ID = "MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr";
export const SOLANA_DEVNET_NETWORK = "solana:EtWTRABZaYq6iMfeYKouRu166VU2xqa1";

export interface SolanaTxReadBack {
  finalized: boolean;
  err: unknown | null;
  logMessages: string[];
}

export interface SolanaMemoTransport {
  /** Submit a signed Memo transaction carrying `memo` ("TC1:<chainHead>") and return its base58 signature. */
  submitMemo(memo: string): Promise<string>;
  /** Read back transaction finality and logs from Solana RPC (`getTransaction`). */
  readBackTransaction(signature: string): Promise<SolanaTxReadBack | null>;
}

/** Formats and validates the UTF-8 Memo string `TC1:<64-hex-sha256>`. */
export function solanaMemoPayload(chainHead: string): string {
  anchorBytes(chainHead);
  return `${ANCHOR_PREFIX}${chainHead}`;
}

/** Verifies that a finalized Solana transaction's logs contain the exact `TC1:<chainHead>` Memo. */
export function checkSolanaMemoReadBack(
  tx: SolanaTxReadBack | null,
  expectedMemo: string
): { verified: boolean; reason: string } {
  if (!tx) return { verified: false, reason: "transaction not found on Solana RPC" };
  if (!tx.finalized) return { verified: false, reason: "transaction not finalized" };
  if (tx.err !== null) return { verified: false, reason: `transaction failed: ${JSON.stringify(tx.err)}` };
  const hasMemoProgram = tx.logMessages.some((l) => l.includes(SOLANA_MEMO_PROGRAM_ID));
  const hasExpectedPayload = tx.logMessages.some((l) => l.includes(expectedMemo));
  if (!hasMemoProgram || !hasExpectedPayload) {
    return { verified: false, reason: `memo log missing ${expectedMemo}` };
  }
  return { verified: true, reason: "finalized Solana Memo transaction with expected TC1:<head>" };
}

/**
 * REAL Solana Memo anchor (`TC1:<chainHead>`).
 * Reports `verifiedOnChain: true` only after RPC read-back confirms finality and exact Memo logs.
 */
export class SolanaMemoAnchor implements ChainAnchor {
  readonly mode: IntegrationMode = "REAL";
  private readonly cluster: "devnet" | "testnet" | "mainnet-beta";
  private readonly network: string;

  constructor(
    private readonly opts: {
      transport: SolanaMemoTransport;
      cluster?: "devnet" | "testnet" | "mainnet-beta";
      network?: string;
      sleep?: (ms: number) => Promise<void>;
    }
  ) {
    this.cluster = opts.cluster ?? "devnet";
    this.network = opts.network ?? SOLANA_DEVNET_NETWORK;
  }

  async anchor(chainHead: string, _purchaseId: string): Promise<AnchorResult> {
    const memo = solanaMemoPayload(chainHead);
    const sig = await retryTransient(() => this.opts.transport.submitMemo(memo), this.opts.sleep);
    const readBack = await retryTransient(() => this.opts.transport.readBackTransaction(sig), this.opts.sleep);
    const check = checkSolanaMemoReadBack(readBack, memo);
    return {
      mode: "REAL",
      chainHead,
      txHash: sig,
      explorerUrl: solanaExplorerTx(sig, this.cluster),
      verifiedOnChain: check.verified,
      network: this.network,
    };
  }
}

/** Offline SIMULATED Solana Memo anchor (never fabricates a signature, Principle VIII). */
export class SimulatedSolanaMemoAnchor implements ChainAnchor {
  readonly mode: IntegrationMode = "SIMULATED";

  async anchor(chainHead: string, _purchaseId: string): Promise<AnchorResult> {
    solanaMemoPayload(chainHead);
    return {
      mode: "SIMULATED",
      chainHead,
      txHash: null,
      explorerUrl: null,
      verifiedOnChain: false,
      network: SOLANA_DEVNET_NETWORK,
    };
  }
}
