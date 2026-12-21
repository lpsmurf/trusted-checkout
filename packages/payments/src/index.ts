import { x402ResourceServer, paymentMiddleware } from "@x402/express";
import { HTTPFacilitatorClient, type FacilitatorClient } from "@x402/core/server";
import { x402Facilitator } from "@x402/core/facilitator";
import { ExactConcordiumScheme as ServerScheme } from "@x402/concordium/exact/server";
import { ExactConcordiumScheme as FacilitatorScheme } from "@x402/concordium/exact/facilitator";
import { toConcordiumFacilitatorSigner, getExplorerTxUrl } from "@x402/concordium";
import type { RequestHandler } from "express";
import type { StoreConfig } from "@trusted-checkout/shared";

export { getExplorerTxUrl };

/**
 * Facilitator: a remote one if X402_FACILITATOR_URL is set, otherwise an in-process
 * facilitator that sponsors the CCD fee with our own testnet sponsor account.
 * Either way the paying agent never needs CCD for gas (constitution principle V).
 */
export function createFacilitator(cfg: StoreConfig): FacilitatorClient {
  if (cfg.facilitatorUrl) return new HTTPFacilitatorClient({ url: cfg.facilitatorUrl });
  if (!cfg.facilitatorAddress || !cfg.facilitatorKey) {
    throw new Error("Set X402_FACILITATOR_URL, or FACILITATOR_ADDRESS + FACILITATOR_PRIVATE_KEY for the in-process sponsor");
  }
  const signer = toConcordiumFacilitatorSigner(cfg.facilitatorAddress, cfg.facilitatorKey, {
    host: cfg.grpcHost,
    port: cfg.grpcPort,
    useTls: true
  });
  const facilitator = new x402Facilitator().register(cfg.network as any, new FacilitatorScheme({ signer }));
  return facilitator as unknown as FacilitatorClient;
}

export interface SettlementEvent {
  payer: string;
  nonce: string;
  txHash: string;
  success: boolean;
  error?: string;
}

/** Pulls sender + nonce out of a Concordium exact-scheme payload so a settlement can be matched to its order. */
export function payerAndNonce(payload: any): { payer: string; nonce: string } {
  const tx = payload?.payload?.signedTransaction ?? payload?.signedTransaction;
  // Only the signed transaction header is authoritative. An outer payload.sender is attacker-controlled
  // metadata and must never satisfy the store's payer binding when the signed header is absent.
  return { payer: String(tx?.header?.sender ?? ""), nonce: String(tx?.header?.nonce ?? "") };
}

export function decodePaymentHeader(header: string | undefined): any | null {
  if (!header) return null;
  try {
    return JSON.parse(Buffer.from(header, "base64").toString("utf8"));
  } catch {
    try { return JSON.parse(header); } catch { return null; }
  }
}

/**
 * x402 paywall for POST /orders/:productId. The price comes from the product in the path.
 * Must be mounted AFTER the badge, eligibility and spend-cap gates (principle III).
 */
export function createPaywall(
  cfg: StoreConfig,
  priceFor: (productId: string) => string | null, // atomic units
  onSettled: (e: SettlementEvent) => Promise<void>,
  facilitator: FacilitatorClient = createFacilitator(cfg)
): RequestHandler {
  const server = new x402ResourceServer(facilitator).register(cfg.network as any, new ServerScheme());
  server.onAfterSettle(async (ctx: any) => {
    const { payer, nonce } = payerAndNonce(ctx.paymentPayload);
    await onSettled({ payer, nonce, txHash: ctx.result.transaction, success: ctx.result.success, error: ctx.result.errorReason });
  });
  server.onSettleFailure(async (ctx: any) => {
    const { payer, nonce } = payerAndNonce(ctx.paymentPayload);
    await onSettled({ payer, nonce, txHash: "", success: false, error: ctx.error?.message });
  });

  return paymentMiddleware(
    {
      "POST /orders/*": {
        accepts: [
          {
            scheme: "exact",
            network: cfg.network as any,
            payTo: cfg.payTo,
            price: (ctx: any) => {
              const path: string = ctx.adapter?.getPath?.() ?? ctx.path ?? "";
              const productId = decodeURIComponent(path.replace(/\/+$/, "").split("/").pop() ?? "");
              const amount = priceFor(productId);
              // Never fall back to a zero price: an unknown product must not be payable.
              if (!/^[1-9]\d*$/.test(amount ?? "")) throw new Error(`no price for product ${JSON.stringify(productId)}`);
              return { amount, asset: cfg.asset };
            },
            maxTimeoutSeconds: 300
          }
        ],
        description: "Trusted Checkout digital goods (Concordium testnet)",
        mimeType: "application/json"
      }
    } as any,
    server
  );
}
