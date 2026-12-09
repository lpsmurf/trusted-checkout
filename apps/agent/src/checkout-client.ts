import { wrapFetchWithPaymentFromConfig, decodePaymentResponseHeader } from "@x402/fetch";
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
  const payFetch = wrapFetchWithPaymentFromConfig(fetch, {
    schemes: [{ network: "ccd:*" as any, client: scheme }],
    spendControls: {
      maxAmountPerPayment: false,
      allowedAssets: [{
        network: TESTNET as any,
        asset: o.asset ?? process.env.X402_ASSET ?? "CCD",
        maxAmountPerPayment: o.maxAmountAtomic ?? process.env.AGENT_MAX_PAYMENT_ATOMIC ?? "50000000"
      }]
    }
  } as any);
  const headers = { "x-agent-badge": o.badge, "content-type": "application/json" };
  const base = o.storeUrl.replace(/\/$/, "");

  return {
    address,
    async catalog() {
      const r = await fetch(`${base}/catalog`);
      return r.json();
    },
    async grantStatus() {
      const r = await fetch(`${base}/grants/${encodeURIComponent(o.badge)}`);
      return r.json();
    },
    async buy(productId: string) {
      const r = await payFetch(`${base}/orders/${encodeURIComponent(productId)}`, { method: "POST", headers });
      const body: any = await r.json().catch(() => ({}));
      const header = r.headers.get("payment-response") ?? r.headers.get("x-payment-response");
      const settlement: any = header ? decodePaymentResponseHeader(header) : null;
      const txHash = settlement?.transaction ?? null;
      return {
        status: r.status,
        ...body,
        txHash,
        explorer: txHash ? getExplorerTxUrl(TESTNET as any, txHash) : null
      };
    },
    async spendLog() {
      const r = await fetch(`${base}/agents/${encodeURIComponent(o.badge)}/spend`);
      return r.json();
    }
  };
}
