import { readFileSync } from "node:fs";
import {
  AccountAddress, BlockHash, TransactionHash, buildAccountSigner, parseWallet,
  type AccountSigner, type BlockItemStatus
} from "@concordium/web-sdk";
import { ConcordiumGRPCNodeClient, credentials } from "@concordium/web-sdk/nodejs";

export const DEFAULT_NODE = "grpc.testnet.concordium.com:20000";

/** The one gRPC call the read-back needs; ConcordiumGRPCNodeClient satisfies it, tests inject a fake. */
export interface BlockItemStatusReader {
  getBlockItemStatus(transactionHash: TransactionHash.Type): Promise<BlockItemStatus>;
}

export interface TxVerification {
  /** the node reports status "finalized" */
  finalized: boolean;
  /** finalized AND an account transaction whose outcome is not "failed" */
  success: boolean;
  /** "received" | "committed" | "finalized" as reported by the node */
  status?: string;
  /** transactionType of the outcome summary, e.g. "registerData", "tokenUpdate", "failed" */
  summaryType?: string;
  blockHash?: string;
  /** JSON-safe summary details (reject reason for failures, data hex for registerData, ...) */
  detail?: unknown;
  /** sender and nonce from the transaction header (read from the block), when available */
  header?: { sender: string; nonce: string };
}

/** Reads one transaction's header (sender + nonce) from the block it was finalized in. */
export type TxHeaderReader = (blockHash: string, txHash: string) => Promise<{ sender: string; nonce: string } | null>;

/**
 * Header reader over the node's GetBlockItems stream. The SDK has no translated wrapper for it,
 * so this uses the generated gRPC client the SDK holds internally.
 */
export function grpcTxHeaderReader(client: ConcordiumGRPCNodeClient): TxHeaderReader {
  return async (blockHash, txHash) => {
    const raw: any = (client as any).client;
    if (!raw?.getBlockItems) throw new Error("gRPC client has no getBlockItems");
    const call = raw.getBlockItems({ blockHashInput: { oneofKind: "given", given: { value: Buffer.from(blockHash, "hex") } } });
    for await (const item of call.responses as AsyncIterable<any>) {
      if (Buffer.from(item?.hash?.value ?? []).toString("hex") !== txHash.toLowerCase()) continue;
      const bi = item.blockItem;
      const tx = bi?.oneofKind === "accountTransaction" ? bi.accountTransaction : bi?.oneofKind === "accountTransactionV1" ? bi.accountTransactionV1 : null;
      const senderBytes = tx?.header?.sender?.value;
      const nonce = tx?.header?.sequenceNumber?.value;
      if (!senderBytes || nonce == null) return null;
      return { sender: AccountAddress.fromBuffer(new Uint8Array(senderBytes).buffer).address, nonce: String(nonce) };
    }
    return null;
  };
}

/** Adds the header (sender + nonce) to a finalized verification; read errors leave it absent (fail closed downstream). */
export async function withTxHeader(v: TxVerification, txHash: string, read: TxHeaderReader): Promise<TxVerification> {
  if (!v.finalized || !v.blockHash) return v;
  try {
    const header = await read(v.blockHash, txHash);
    return header ? { ...v, header } : v;
  } catch {
    return v;
  }
}

/** Testnet gRPC client over TLS. nodeUrl is "host:port" (CONCORDIUM_NODE_URL). */
export function grpcClient(nodeUrl: string = DEFAULT_NODE): ConcordiumGRPCNodeClient {
  const [host, port] = nodeUrl.split(":");
  return new ConcordiumGRPCNodeClient(host, Number(port ?? 20000), credentials.createSsl());
}

export interface ChainSigner { address: AccountAddress.Type; signer: AccountSigner }

/** Keys from a Concordium wallet export file, or base58 address + hex private key. Never logged. */
export function loadSigner(opts: { walletPath?: string; address?: string; privateKey?: string }): ChainSigner {
  if (opts.walletPath) {
    const w = parseWallet(readFileSync(opts.walletPath, "utf8"));
    return { address: AccountAddress.fromBase58(w.value.address), signer: buildAccountSigner(w) };
  }
  if (!opts.address || !opts.privateKey) throw new Error("need a wallet export path, or account address + private key");
  return { address: AccountAddress.fromBase58(opts.address), signer: buildAccountSigner(opts.privateKey) };
}

/** Converts SDK values (bigint, AccountAddress, hashes, ...) into plain JSON. */
export function jsonSafe(v: unknown): unknown {
  return JSON.parse(JSON.stringify(v, (_k, x) => (typeof x === "bigint" ? x.toString() : x)) ?? "null");
}

const hashHex = (h: unknown): string | undefined => {
  if (h == null) return undefined;
  if (typeof h === "string") return h;
  try { return BlockHash.toHexString(h as BlockHash.Type); } catch { return String(h); }
};

/**
 * Reads a transaction back from the node (getBlockItemStatus) and interprets it.
 * success is true only for a finalized account transaction whose summary is known and not "failed".
 */
export async function verifyTransaction(client: BlockItemStatusReader, txHash: string): Promise<TxVerification> {
  if (!/^[0-9a-fA-F]{64}$/.test(txHash)) return { finalized: false, success: false, detail: "not a 32-byte hex transaction hash" };
  const status = await client.getBlockItemStatus(TransactionHash.fromHexString(txHash.toLowerCase()));
  return interpretStatus(status);
}

export function interpretStatus(status: BlockItemStatus): TxVerification {
  const s = String((status as any)?.status ?? "");
  if (s !== "finalized") {
    const outcomes: any[] = (status as any)?.outcomes ?? [];
    return { finalized: false, success: false, status: s || undefined, detail: outcomes.length ? `committed in ${outcomes.length} block(s), not finalized yet` : "not in a block yet" };
  }
  const outcome: any = (status as any).outcome;
  const blockHash = hashHex(outcome?.blockHash);
  const summary: any = outcome?.summary;
  if (summary == null) return { finalized: true, success: false, status: s, blockHash, summaryType: "unknown", detail: "summary type unknown to this SDK version" };
  if (summary.type !== "accountTransaction") {
    return { finalized: true, success: false, status: s, blockHash, summaryType: String(summary.type), detail: "not an account transaction" };
  }
  const summaryType = String(summary.transactionType);
  if (summaryType === "failed") {
    return { finalized: true, success: false, status: s, blockHash, summaryType, detail: jsonSafe({ failedTransactionType: summary.failedTransactionType, rejectReason: summary.rejectReason }) };
  }
  let detail: unknown = { transactionType: summaryType };
  if (summaryType === "registerData") detail = { data: summary.dataRegistered?.data ?? null };
  else if (summaryType === "tokenUpdate" || summaryType === "transfer" || summaryType === "transferWithMemo") {
    detail = jsonSafe({ transactionType: summaryType, sender: summary.sender, events: summary.events, transfer: summary.transfer, sponsor: summary.sponsor });
  }
  return { finalized: true, success: true, status: s, blockHash, summaryType, detail };
}

/** Polls verifyTransaction until finalized or attempts run out. Read errors are retried, the last one reported. */
export async function waitForVerification(
  client: BlockItemStatusReader,
  txHash: string,
  opts: { attempts?: number; delayMs?: number; sleep?: (ms: number) => Promise<void> } = {}
): Promise<TxVerification> {
  const attempts = opts.attempts ?? 20;
  const delayMs = opts.delayMs ?? 3000;
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  let last: TxVerification = { finalized: false, success: false, detail: "not checked" };
  for (let i = 0; i < attempts; i++) {
    try {
      last = await verifyTransaction(client, txHash);
      if (last.finalized) return last;
    } catch (e) {
      last = { finalized: false, success: false, detail: `read-back error: ${(e as Error).message}` };
    }
    if (i < attempts - 1) await sleep(delayMs);
  }
  return last;
}

const isNativeCcd = (asset: string) => asset === "" || asset.toUpperCase() === "CCD";
const addr = (x: any): string | null => (typeof x === "string" ? x : typeof x?.address === "string" ? x.address : null);
const tokenIdOf = (x: any): string | null => (typeof x === "string" ? x : typeof x?.value === "string" ? x.value : null);

/**
 * Checks that a verified transaction is the payment we expect: from the agent (when known), to
 * `payTo`, for exactly `amount` atomic units of `asset`. A finalized, successful tx is not enough
 * on its own: the hash comes from the store's PAYMENT-RESPONSE header and could name any transfer.
 * Native CCD is only a transfer/transferWithMemo; a token is only a tokenUpdate whose transfer
 * event carries that token id. Returns null when it matches, else the reason.
 */
export function paymentMismatch(v: TxVerification, want: { payTo: string; amount: string | number | bigint; asset: string; from?: string | null }): string | null {
  const d: any = v.detail ?? {};
  const amount = BigInt(want.amount);
  if (want.from && addr(d.sender) !== want.from) return `sender ${addr(d.sender) ?? "unknown"} is not the agent ${want.from}`;
  if (isNativeCcd(want.asset)) {
    if (v.summaryType !== "transfer" && v.summaryType !== "transferWithMemo") return `transaction type ${v.summaryType ?? "unknown"} is not a CCD transfer`;
    const to = addr(d.transfer?.to);
    if (to !== want.payTo) return `recipient ${to ?? "unknown"} is not payTo ${want.payTo}`;
    const got = d.transfer?.amount;
    if (got == null || !/^\d+$/.test(String(got)) || BigInt(String(got)) !== amount) return `amount ${got ?? "unknown"} is not ${amount}`;
    return null;
  }
  if (v.summaryType !== "tokenUpdate") return `transaction type ${v.summaryType ?? "unknown"} is not a ${want.asset} token transfer`;
  // PLT transfer: look for a transfer event of this token to payTo carrying exactly the amount (token units).
  const events: any[] = Array.isArray(d.events) ? d.events : [];
  const hit = events.some((e) => {
    const ev = e?.details ?? e;
    const tokenId = tokenIdOf(ev?.tokenId ?? e?.tokenId);
    if (tokenId === null || tokenId.toLowerCase() !== want.asset.toLowerCase()) return false;
    const to = addr(ev?.to) ?? addr(ev?.to?.address);
    const value = ev?.amount?.value ?? ev?.amount;
    return to === want.payTo && value != null && /^\d+$/.test(String(value)) && BigInt(String(value)) === amount;
  });
  return hit ? null : `no ${want.asset} transfer of ${amount} to ${want.payTo} in the transaction`;
}

/**
 * Checks that a verified transaction is the very one the agent signed: same sender and same
 * account nonce (sender + nonce identify exactly one transaction on chain). The tx hash itself
 * cannot be recomputed client-side because the fee sponsor's signature is part of it.
 * Returns null when it is ours, else the reason.
 */
export function paymentNotOurs(v: TxVerification, signed: { sender: string; nonce: string } | null | undefined): string | null {
  if (!signed) return "the payer did not report the signed payment (sender + nonce)";
  if (!v.header) return "could not read the transaction header (sender + nonce) back from the chain";
  if (v.header.sender !== signed.sender) return `on-chain sender ${v.header.sender} is not the signer ${signed.sender}`;
  if (String(v.header.nonce) !== String(signed.nonce)) return `on-chain nonce ${v.header.nonce} is not the signed nonce ${signed.nonce}`;
  return null;
}
