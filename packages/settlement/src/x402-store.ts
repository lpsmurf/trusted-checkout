import { CONCORDIUM_TESTNET_CAIP2, ccdExplorerTx } from "@trusted-checkout/shared";
import { failure, moneyOf, type PaymentChallenge, type PaymentOutcome, type SettlementAdapter } from "./challenge.js";
import { DEFAULT_NODE, grpcClient, grpcTxHeaderReader, paymentMismatch, paymentNotOurs, waitForVerification, withTxHeader, type TxVerification } from "./chain.js";

/** One accepted payment option from the store's 402 PAYMENT-REQUIRED. */
export interface StoreRequirement { scheme?: string; network: string; asset: string; amount: string; payTo: string }

/** What the agent actually signed: sender account and account nonce of the payment transaction. */
export interface SignedPayment { sender: string; nonce: string }

/**
 * Pays one order: 402 -> sign -> retry, done by the x402 client. Injected in tests.
 * `signed` is the sender + nonce of the transaction the agent signed; the read-back must match it.
 */
export type StorePayer = (args: { productId: string; asset: string; maxAmountAtomic: string; payTo: string; exactAmountAtomic: string }) =>
  Promise<{ status: number; body: any; txHash: string | null; from?: string | null; signed?: SignedPayment | null }>;

export interface X402StoreOptions {
  storeUrl: string;
  badge: string;
  walletPath?: string;
  account?: string;
  privateKey?: string;
  /** "host:port", default testnet */
  grpcUrl?: string;
  network?: string;
  fetchImpl?: typeof fetch;
  payer?: StorePayer;
  /** Read-back; the default also reads the tx header (sender + nonce) from its block. */
  verify?: (txHash: string) => Promise<TxVerification>;
}

/** Decodes x402 PAYMENT-REQUIRED (base64 JSON header, v2) or a JSON body with `accepts` (v1). */
export function decodeRequirements(header: string | null, body: unknown): StoreRequirement[] {
  let doc: any = null;
  if (header) {
    try { doc = JSON.parse(Buffer.from(header, "base64").toString("utf8")); }
    catch { try { doc = JSON.parse(header); } catch { doc = null; } }
  }
  if (!doc && body && typeof body === "object") doc = body;
  const accepts: any[] = Array.isArray(doc?.accepts) ? doc.accepts : [];
  return accepts.map((a) => ({
    scheme: a.scheme,
    network: String(a.network ?? ""),
    asset: String(a.asset ?? ""),
    amount: String(a.amount ?? a.maxAmountRequired ?? ""),
    payTo: String(a.payTo ?? "")
  }));
}

/**
 * Compares the challenge with what the store asks. Every option the agent's x402 policy would
 * accept (testnet + same asset) must carry exactly the challenge's payTo and amount, and there
 * must be at least one. Returns null when it matches, else the reason.
 */
export function compareChallenge(ch: PaymentChallenge, reqs: StoreRequirement[], network = CONCORDIUM_TESTNET_CAIP2): string | null {
  const usable = reqs.filter((r) => r.network === network && r.asset.toLowerCase() === ch.asset.toLowerCase());
  if (!usable.length) {
    return `store offers no ${ch.asset} option on ${network} (offers: ${reqs.map((r) => `${r.amount} ${r.asset} on ${r.network}`).join(", ") || "none"})`;
  }
  for (const r of usable) {
    if (r.payTo !== ch.payTo) return `store payTo ${r.payTo} != challenge payTo ${ch.payTo}`;
    if (!/^\d+$/.test(r.amount) || BigInt(r.amount) !== BigInt(ch.amount)) return `store amount ${r.amount} != challenge amount ${ch.amount}`;
  }
  return null;
}

/**
 * REAL settlement against the live Trusted Checkout store over x402 on Concordium testnet.
 * 1. POST /orders/:productId without payment; the store's gates run and it answers 402.
 * 2. Decode PAYMENT-REQUIRED and refuse with CHALLENGE_MISMATCH unless it equals the challenge.
 * 3. Pay with the agent's x402 client, capped at exactly the challenge amount and asset.
 * 4. Read the settlement tx back from the chain; verifiedOnChain only if finalized + successful,
 *    the agent -> payTo transfer of exactly the amount and asset, and the very tx the agent signed
 *    (same sender + nonce), so the store cannot name an older matching transfer.
 */
export class X402StoreSettlement implements SettlementAdapter {
  readonly mode = "REAL" as const;
  private base: string;
  private fetchImpl: typeof fetch;
  private network: string;

  constructor(private o: X402StoreOptions) {
    if (!o.storeUrl) throw new Error("X402StoreSettlement: storeUrl required");
    if (!o.badge) throw new Error("X402StoreSettlement: agent badge required");
    this.base = o.storeUrl.replace(/\/$/, "");
    this.fetchImpl = o.fetchImpl ?? fetch;
    this.network = o.network ?? CONCORDIUM_TESTNET_CAIP2;
  }

  async pay(ch: PaymentChallenge, _now: Date): Promise<PaymentOutcome> {
    const url = `${this.base}/orders/${encodeURIComponent(ch.productId)}`;
    let pre: Response;
    try {
      pre = await this.fetchImpl(url, { method: "POST", headers: { "x-agent-badge": this.o.badge, "content-type": "application/json" } });
    } catch (e) {
      return failure(ch, this.mode, `STORE_UNREACHABLE: ${(e as Error).message}`);
    }
    const preBody: any = await pre.json().catch(() => null);
    if (pre.status !== 402) {
      return failure(ch, this.mode, `STORE_REFUSED: HTTP ${pre.status}${preBody?.reason ? ` ${preBody.reason}` : ""}`);
    }
    const reqs = decodeRequirements(pre.headers.get("payment-required"), preBody);
    const mismatch = compareChallenge(ch, reqs, this.network);
    if (mismatch) return failure(ch, this.mode, "CHALLENGE_MISMATCH", { providerReceipt: null, detail: mismatch });

    let paid: Awaited<ReturnType<StorePayer>>;
    try {
      paid = await (this.o.payer ?? this.defaultPayer())({ productId: ch.productId, asset: ch.asset, maxAmountAtomic: String(ch.amount), payTo: ch.payTo, exactAmountAtomic: String(ch.amount) });
    } catch (e) {
      return failure(ch, this.mode, `PAYMENT_ERROR: ${(e as Error).message}`);
    }
    const txHash = paid.txHash && /^[0-9a-fA-F]{64}$/.test(paid.txHash) ? paid.txHash.toLowerCase() : null;
    const receipt = typeof paid.body?.fulfilmentCode === "string" ? paid.body.fulfilmentCode : null;
    if (!txHash) {
      return failure(ch, this.mode, `NO_SETTLEMENT_TX: HTTP ${paid.status}${paid.body?.reason ? ` ${paid.body.reason}` : ""}`, { providerReceipt: receipt });
    }

    let v: TxVerification;
    try {
      v = await (this.o.verify ?? this.defaultVerify())(txHash);
    } catch (e) {
      v = { finalized: false, success: false, detail: `read-back error: ${(e as Error).message}` };
    }
    const failedOnChain = v.finalized && !v.success;
    // A finalized, successful tx must also be this payment: agent -> payTo, exact amount and asset,
    // and the transaction the agent signed for this purchase (sender + nonce), not an older look-alike.
    const chainMismatch = v.finalized && v.success ? paymentMismatch(v, { payTo: ch.payTo, amount: ch.amount, asset: ch.asset, from: paid.from ?? null }) : null;
    const notOurs = v.finalized && v.success && !chainMismatch ? paymentNotOurs(v, paid.signed) : null;
    const verified = v.finalized && v.success && !chainMismatch && !notOurs;
    // Success means the store answered 2xx AND the payment is read back from the chain. A tx that is
    // not finalized yet is reported as not ok (NOT_YET_VERIFIED, tx hash kept) rather than as paid.
    const ok = paid.status >= 200 && paid.status < 300 && verified;
    const error = failedOnChain
      ? `TX_FAILED_ON_CHAIN: ${JSON.stringify(v.detail)}`
      : chainMismatch ? `PAYMENT_MISMATCH_ON_CHAIN: ${chainMismatch}`
      : notOurs ? `PAYMENT_NOT_OURS: ${notOurs}`
      : !v.finalized ? `NOT_YET_VERIFIED: ${String(v.detail ?? "")}`
      : !ok ? `STORE_HTTP_${paid.status}` : undefined;
    return {
      ok,
      mode: this.mode,
      purchaseId: ch.purchaseId,
      amount: moneyOf(ch),
      payTo: ch.payTo,
      txHash,
      explorerUrl: ccdExplorerTx(txHash),
      verifiedOnChain: verified,
      providerReceipt: receipt,
      ...(error ? { error } : {})
    };
  }

  /** The agent's existing x402 client (apps/agent checkout-client): testnet only, asset allow-list, per-payment cap. */
  private defaultPayer(): StorePayer {
    return async ({ productId, asset, maxAmountAtomic, payTo, exactAmountAtomic }) => {
      const { createCheckoutClient } = await import("@trusted-checkout/agent/src/checkout-client.js");
      const client = createCheckoutClient({
        storeUrl: this.base,
        badge: this.o.badge,
        walletPath: this.o.walletPath,
        account: this.o.account,
        privateKey: this.o.privateKey,
        grpcUrl: this.o.grpcUrl ?? DEFAULT_NODE,
        asset,
        maxAmountAtomic,
        // Pinned on the 402 that is actually signed, so the store cannot switch payee or price after the pre-flight check.
        payTo,
        exactAmountAtomic
      });
      const r: any = await client.buy(productId);
      const { status, txHash, explorer: _e, ...body } = r ?? {};
      const { signed, ...rest } = body;
      return { status: Number(status), body: rest, txHash: txHash ?? null, from: client.address, signed: signed ?? null };
    };
  }

  private defaultVerify() {
    return async (txHash: string) => {
      const client = grpcClient(this.o.grpcUrl ?? DEFAULT_NODE);
      const v = await waitForVerification(client, txHash, { attempts: 20, delayMs: 3000 });
      return withTxHeader(v, txHash, grpcTxHeaderReader(client));
    };
  }
}
