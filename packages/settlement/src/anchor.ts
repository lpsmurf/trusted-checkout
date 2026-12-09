import {
  AccountTransactionType, DataBlob, TransactionExpiry, TransactionHash, signTransaction,
  type AccountTransaction, type AccountTransactionSignature, type AccountSigner, type ConcordiumGRPCClient
} from "@concordium/web-sdk";
import { CONCORDIUM_TESTNET_CAIP2, ccdExplorerTx, type AnchorResult, type IntegrationMode } from "@trusted-checkout/shared";
import { DEFAULT_NODE, grpcClient, interpretStatus, loadSigner, waitForVerification, type ChainSigner, type TxVerification } from "./chain.js";

export interface AuditAnchor {
  readonly mode: IntegrationMode;
  anchor(chainHead: string, purchaseId: string): Promise<AnchorResult>;
}

/** Prefix for anchored data so the bytes are recognisable on the explorer. */
export const ANCHOR_PREFIX = "TC1:";

/** UTF-8 bytes of "TC1:<chainHead>". chainHead must be a 64-hex sha256 (hash only, no PII). */
export function anchorBytes(chainHead: string): Uint8Array {
  if (!/^[0-9a-f]{64}$/.test(chainHead)) throw new Error("anchor: chainHead must be a lowercase 64-hex sha256");
  const bytes = new TextEncoder().encode(`${ANCHOR_PREFIX}${chainHead}`);
  if (bytes.length > 256) throw new Error("anchor: data exceeds 256 bytes");
  return bytes;
}

const toHex = (b: Uint8Array) => Buffer.from(b).toString("hex");

/**
 * Checks a read-back status: finalized, successful, a registerData summary, and data equal
 * to the expected bytes. The node returns the raw registered bytes; a 2-byte big-endian
 * length-prefixed encoding of the same bytes is also accepted.
 */
export function checkAnchorReadBack(status: Parameters<typeof interpretStatus>[0], expected: Uint8Array): { verified: boolean; reason: string; verification: TxVerification } {
  const v = interpretStatus(status);
  if (!v.finalized) return { verified: false, reason: "not finalized", verification: v };
  if (!v.success) return { verified: false, reason: `transaction failed: ${JSON.stringify(v.detail)}`, verification: v };
  if (v.summaryType !== "registerData") return { verified: false, reason: `unexpected transaction type ${v.summaryType}`, verification: v };
  const got = String((v.detail as any)?.data ?? "").toLowerCase();
  const want = toHex(expected);
  const prefixed = expected.length.toString(16).padStart(4, "0") + want;
  if (got !== want && got !== prefixed) return { verified: false, reason: `registered data ${got || "(none)"} != expected ${want}`, verification: v };
  return { verified: true, reason: "finalized registerData with expected bytes", verification: v };
}

export type AnchorClient = Pick<ConcordiumGRPCClient, "getNextAccountNonce" | "sendAccountTransaction" | "waitForTransactionFinalization" | "getBlockItemStatus">;

export interface ConcordiumDataAnchorOptions {
  client: AnchorClient;
  signer: ChainSigner;
  network?: string;
  /** ms to wait for finalization before falling back to polling; default 120 s */
  finalizationTimeoutMs?: number;
  sign?: (tx: AccountTransaction, signer: AccountSigner) => Promise<AccountTransactionSignature>;
  sleep?: (ms: number) => Promise<void>;
}

/**
 * REAL anchor: a RegisterData account transaction on Concordium testnet carrying
 * "TC1:<audit chain head>". verifiedOnChain is true only after the transaction is read back
 * with getBlockItemStatus as finalized registerData with exactly those bytes.
 */
/** Transient node errors seen on the public testnet gateway (502/503/429, UNAVAILABLE). */
export function isTransientNodeError(e: unknown): boolean {
  const msg = `${(e as { code?: unknown })?.code ?? ""} ${e instanceof Error ? e.message : String(e)}`;
  return /UNAVAILABLE|HTTP status code 5\d\d|429|Too Many Requests|ECONNRESET|ETIMEDOUT/i.test(msg);
}

/** Retries `fn` on transient node errors only (5 tries, 2/4/8/16 s); other errors are thrown at once. */
export async function retryTransient<T>(fn: () => Promise<T>, sleep: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms)), tries = 5): Promise<T> {
  for (let i = 1; ; i++) {
    try { return await fn(); } catch (e) {
      if (i >= tries || !isTransientNodeError(e)) throw e;
      await sleep(2000 * 2 ** (i - 1));
    }
  }
}

export class ConcordiumDataAnchor implements AuditAnchor {
  readonly mode = "REAL" as const;
  constructor(private o: ConcordiumDataAnchorOptions) {}

  async anchor(chainHead: string, _purchaseId: string): Promise<AnchorResult> {
    const bytes = anchorBytes(chainHead);
    const { client, signer } = this.o;
    const nonce = await retryTransient(() => client.getNextAccountNonce(signer.address), this.o.sleep);
    const tx: AccountTransaction = {
      header: { sender: signer.address, nonce: nonce.nonce, expiry: TransactionExpiry.futureMinutes(5) },
      type: AccountTransactionType.RegisterData,
      payload: { data: new DataBlob(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer) }
    };
    const signature = await (this.o.sign ?? signTransaction)(tx, signer.signer);
    // Same signed transaction (same nonce) on every try: a resend can never create a second anchor.
    const hash = await retryTransient(() => client.sendAccountTransaction(tx, signature), this.o.sleep);
    const txHash = TransactionHash.toHexString(hash);

    try {
      await client.waitForTransactionFinalization(hash, this.o.finalizationTimeoutMs ?? 120_000);
    } catch {
      // fall through to polling the status below
    }
    await waitForVerification(client, txHash, { attempts: 10, delayMs: 3000, sleep: this.o.sleep });
    let verified = false;
    try {
      verified = checkAnchorReadBack(await client.getBlockItemStatus(hash), bytes).verified;
    } catch {
      verified = false;
    }
    return {
      mode: this.mode,
      chainHead,
      txHash,
      explorerUrl: ccdExplorerTx(txHash),
      verifiedOnChain: verified,
      network: this.o.network ?? CONCORDIUM_TESTNET_CAIP2
    };
  }
}

/** SIMULATED anchor: nothing is sent; txHash and explorerUrl are null, never verified. */
export class SimulatedAnchor implements AuditAnchor {
  readonly mode = "SIMULATED" as const;
  async anchor(chainHead: string, _purchaseId: string): Promise<AnchorResult> {
    anchorBytes(chainHead);
    return { mode: this.mode, chainHead, txHash: null, explorerUrl: null, verifiedOnChain: false, network: "simulated" };
  }
}

type Env = Record<string, string | undefined>;

/**
 * ANCHOR_MODE=real plus a signer (ANCHOR_WALLET, or ANCHOR_ACCOUNT + ANCHOR_PRIVATE_KEY,
 * else OWNER_WALLET, or OWNER_ACCOUNT + OWNER_PRIVATE_KEY) gives ConcordiumDataAnchor on
 * CONCORDIUM_NODE_URL; anything else gives SimulatedAnchor with `why` saying so.
 */
export function makeAnchorFromEnv(env: Env = process.env): { anchor: AuditAnchor; why: string } {
  if ((env.ANCHOR_MODE ?? "").toLowerCase() !== "real") {
    return { anchor: new SimulatedAnchor(), why: "SIMULATED: ANCHOR_MODE is not 'real'" };
  }
  const src = env.ANCHOR_WALLET ? { walletPath: env.ANCHOR_WALLET, label: "ANCHOR_WALLET" }
    : env.ANCHOR_ACCOUNT && env.ANCHOR_PRIVATE_KEY ? { address: env.ANCHOR_ACCOUNT, privateKey: env.ANCHOR_PRIVATE_KEY, label: "ANCHOR_ACCOUNT" }
    : env.OWNER_WALLET ? { walletPath: env.OWNER_WALLET, label: "OWNER_WALLET" }
    : env.OWNER_ACCOUNT && env.OWNER_PRIVATE_KEY ? { address: env.OWNER_ACCOUNT, privateKey: env.OWNER_PRIVATE_KEY, label: "OWNER_ACCOUNT" }
    : null;
  if (!src) {
    return { anchor: new SimulatedAnchor(), why: "SIMULATED: ANCHOR_MODE=real but no ANCHOR_WALLET, ANCHOR_ACCOUNT+ANCHOR_PRIVATE_KEY, OWNER_WALLET or OWNER_ACCOUNT+OWNER_PRIVATE_KEY set" };
  }
  let signer: ChainSigner;
  try {
    signer = loadSigner(src);
  } catch (e) {
    return { anchor: new SimulatedAnchor(), why: `SIMULATED: could not load anchor signer from ${src.label}: ${(e as Error).message}` };
  }
  const node = env.CONCORDIUM_NODE_URL ?? DEFAULT_NODE;
  return {
    anchor: new ConcordiumDataAnchor({ client: grpcClient(node), signer }),
    why: `REAL: RegisterData on Concordium testnet via ${node}, signer ${signer.address.address} from ${src.label}`
  };
}

/** Reads an anchor transaction back by hash and checks it registered exactly "TC1:<chainHead>". */
export async function readAnchor(client: Pick<AnchorClient, "getBlockItemStatus">, txHash: string, chainHead: string) {
  if (!/^[0-9a-fA-F]{64}$/.test(txHash)) return { verified: false, reason: "not a 32-byte hex transaction hash" };
  const status = await client.getBlockItemStatus(TransactionHash.fromHexString(txHash.toLowerCase()));
  const r = checkAnchorReadBack(status, anchorBytes(chainHead));
  return { verified: r.verified, reason: r.reason };
}
