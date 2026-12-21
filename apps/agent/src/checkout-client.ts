import { wrapFetchWithPayment, decodePaymentResponseHeader, x402Client } from "@x402/fetch";
import { ExactConcordiumScheme } from "@x402/concordium/exact/client";
import { getExplorerTxUrl } from "@x402/concordium";
import { AccountAddress, buildAccountSigner, parseWallet } from "@concordium/web-sdk";
import { readFileSync } from "node:fs";

export const TESTNET = "ccd:4221332d34e1694168c2a0c0b3fd0f27";

export interface CheckoutClientOptions {
  storeUrl: string;
  badge: string;
  walletPath?: string;
  account?: string;
  privateKey?: string;
  grpcUrl?: string;
  /** Payment asset the agent may pay with (the store's X402_ASSET). Default "CCD". */
  asset?: string;
  /** Hard per-payment cap in atomic units, enforced by the x402 client before signing. Default 50 CCD. */
  maxAmountAtomic?: string;
  /** If set, the x402 client only signs a payment to exactly this account. */
  payTo?: string;
  /** If set, the x402 client only signs a payment of exactly this atomic amount. */
  exactAmountAtomic?: string;
}

/** Optional pins checked on the very 402 that gets signed (not on an earlier pre-flight). */
export interface PaymentPins { payTo?: string; exactAmountAtomic?: string }

/**
 * Hard payment policy, applied by the x402 client before anything is signed.
 * x402's spendControls always let the scheme's default asset through (uncapped once the
 * global cap is off), so this policy is the real allow-list: only `asset` on Concordium
 * testnet, and never more than `maxAmountAtomic` per payment.
 */
export function agentPaymentPolicy(asset: string, maxAmountAtomic: string, pins: PaymentPins = {}) {
  if (!/^\d+$/.test(maxAmountAtomic)) throw new Error(`maxAmountAtomic must be an integer atomic amount, got ${JSON.stringify(maxAmountAtomic)}`);
  if (pins.exactAmountAtomic !== undefined && !/^\d+$/.test(pins.exactAmountAtomic)) throw new Error(`exactAmountAtomic must be an integer atomic amount, got ${JSON.stringify(pins.exactAmountAtomic)}`);
  if (pins.payTo !== undefined && !pins.payTo) throw new Error("payTo pin must not be empty");
  const cap = BigInt(maxAmountAtomic);
  const exact = pins.exactAmountAtomic !== undefined ? BigInt(pins.exactAmountAtomic) : null;
  return <R extends { network: string; asset: string; amount?: string; maxAmountRequired?: string; payTo?: string }>(_version: number, reqs: R[]): R[] =>
    reqs.filter((r) => {
      const amount = String(r.amount ?? r.maxAmountRequired ?? "");
      if (r.network !== TESTNET || String(r.asset).toLowerCase() !== asset.toLowerCase() || !/^\d+$/.test(amount)) return false;
      const a = BigInt(amount);
      if (a > cap) return false;
      if (exact !== null && a !== exact) return false;
      if (pins.payTo !== undefined && r.payTo !== pins.payTo) return false;
      return true;
    });
}

/** x402 client configuration for the agent: testnet scheme only, spend controls plus the hard policy. */
export function agentX402Config(scheme: unknown, asset: string, maxAmountAtomic: string, pins: PaymentPins = {}): any {
  return {
    schemes: [{ network: TESTNET, client: scheme }],
    spendControls: { maxAmountPerPayment: false, allowedAssets: [{ network: TESTNET, asset, maxAmountPerPayment: maxAmountAtomic }] },
    policies: [agentPaymentPolicy(asset, maxAmountAtomic, pins)]
  };
}

/** Sender + account nonce of the payment transaction the agent signed. */
export interface SignedPayment { sender: string; nonce: string }

/**
 * Reads sender + nonce from the x402 payment payload the Concordium scheme created
 * (payload.signedTransaction.header). Null if the payload has another shape.
 */
export function signedPaymentOf(paymentPayload: any): SignedPayment | null {
  const h = paymentPayload?.payload?.signedTransaction?.header;
  const sender = typeof h?.sender === "string" ? h.sender : null;
  const nonce = h?.nonce;
  if (!sender || nonce == null || !/^\d+$/.test(String(nonce))) return null;
  return { sender, nonce: String(nonce) };
}

/** Merges per-call pins over the client's pins; a per-call pin may not contradict a client pin. */
export function mergePins(base: PaymentPins, call: PaymentPins = {}): PaymentPins {
  for (const k of ["payTo", "exactAmountAtomic"] as const) {
    if (base[k] !== undefined && call[k] !== undefined && base[k] !== call[k]) throw new Error(`${k} pin ${call[k]} contradicts the client's ${base[k]}`);
  }
  return { payTo: call.payTo ?? base.payTo, exactAmountAtomic: call.exactAmountAtomic ?? base.exactAmountAtomic };
}

/**
 * Store client used by the agent's tools. Every request carries the agent's
 * Verified by Concordium badge; paid requests go through the x402 Concordium client,
 * which sender-signs a sponsored transfer (the facilitator pays the CCD fee).
 */
export function createCheckoutClient(o: CheckoutClientOptions) {
  let address: string, signer;
  if (o.walletPath) {
    const w = parseWallet(readFileSync(o.walletPath, "utf8"));
    address = w.value.address;
    signer = buildAccountSigner(w);
  } else {
    if (!o.account || !o.privateKey) throw new Error("Agent needs AGENT_WALLET or AGENT_ACCOUNT + AGENT_PRIVATE_KEY");
    address = o.account;
    signer = buildAccountSigner(o.privateKey);
  }
  const [host, port] = (o.grpcUrl ?? "grpc.testnet.concordium.com:20000").split(":");
  const scheme = new ExactConcordiumScheme({ accountAddress: AccountAddress.fromBase58(address), signer }, { grpcUrl: `${host}:${port}`, useTls: true } as any);
  // Only pay in the configured asset on Concordium testnet, and never more than the cap per payment.
  const asset = o.asset ?? process.env.X402_ASSET ?? "CCD";
  const maxAmountAtomic = o.maxAmountAtomic ?? process.env.AGENT_MAX_PAYMENT_ATOMIC ?? "50000000";
  const basePins: PaymentPins = { payTo: o.payTo, exactAmountAtomic: o.exactAmountAtomic };
  // One x402 client per buy, so the pins apply to that order and the signed payload is that order's.
  const payFetchFor = (pins: PaymentPins, onSigned: (s: SignedPayment | null) => void) => {
    const client = x402Client.fromConfig(agentX402Config(scheme, asset, maxAmountAtomic, pins));
    client.onAfterPaymentCreation(async ({ paymentPayload }) => onSigned(signedPaymentOf(paymentPayload)));
    return wrapFetchWithPayment(fetch, client);
  };
  const headers = { "x-agent-badge": o.badge, "content-type": "application/json" };
  const base = o.storeUrl.replace(/\/$/, "");
  const readJson = async (url: string, label: string) => {
    const r = await fetch(url);
    if (!r.ok) throw new Error(`${label} request failed with HTTP ${r.status}`);
    try { return await r.json(); }
    catch { throw new Error(`${label} returned invalid JSON`); }
  };

  return {
    address,
    async catalog() {
      return readJson(`${base}/catalog`, "catalog");
    },
    async grantStatus() {
      return readJson(`${base}/grants/${encodeURIComponent(o.badge)}`, "grant status");
    },
    /** Buys one product. `pins` narrow what may be signed for this order (never loosen the client's). `signed` reports what was signed. */
    async buy(productId: string, pins: PaymentPins = {}) {
      let signed: SignedPayment | null = null;
      const payFetch = payFetchFor(mergePins(basePins, pins), (s) => { signed = s; });
      const r = await payFetch(`${base}/orders/${encodeURIComponent(productId)}`, { method: "POST", headers });
      const body: any = await r.json().catch(() => ({}));
      const header = r.headers.get("payment-response") ?? r.headers.get("x-payment-response");
      const settlement: any = header ? decodePaymentResponseHeader(header) : null;
      const txHash = settlement?.transaction ?? null;
      return {
        status: r.status,
        ...body,
        txHash,
        signed: signed as SignedPayment | null,
        explorer: txHash ? getExplorerTxUrl(TESTNET as any, txHash) : null
      };
    },
    async spendLog() {
      return readJson(`${base}/agents/${encodeURIComponent(o.badge)}/spend`, "spend log");
    }
  };
}
