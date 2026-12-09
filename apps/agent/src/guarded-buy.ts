import type { PaymentPins } from "./checkout-client.js";

/**
 * Spend guard for the legacy entry points (Mastra agent, scripts/demo.ts). The LLM prompt is not
 * a control: every buy is pinned to the configured payee and to the catalogue price fetched just
 * before, and a per-process total budget is enforced in code.
 */
export interface BuyGuardConfig {
  /** Store account the agent may pay. From configuration (STORE_PAY_TO), never from a 402 response. */
  payTo: string;
  /** Payment asset (X402_ASSET). */
  asset: string;
  /** Total the process may spend, in atomic units of `asset`. */
  budgetAtomic: bigint;
}

/** The store client surface the guard needs (createCheckoutClient satisfies it). */
export interface GuardableStore {
  catalog(): Promise<any>;
  buy(productId: string, pins?: PaymentPins): Promise<any>;
}

/** Decimal string ("20", "2.5") to atomic units; throws on anything else. */
export function toAtomicUnits(amount: string, decimals: number): bigint {
  const m = /^(\d+)(?:\.(\d+))?$/.exec(amount.trim());
  if (!m) throw new Error(`not a decimal amount: ${JSON.stringify(amount)}`);
  const frac = m[2] ?? "";
  if (frac.length > decimals) throw new Error(`${amount} has more than ${decimals} decimals`);
  return BigInt(m[1] + frac.padEnd(decimals, "0"));
}

/**
 * Reads the guard from env. STORE_PAY_TO is required (a clear error if unset); AGENT_BUDGET_CCD is
 * the per-process total in whole units of the payment asset (CCD by default), default 20.
 */
export function buyGuardFromEnv(env: Record<string, string | undefined>): BuyGuardConfig {
  const payTo = (env.STORE_PAY_TO ?? "").trim();
  if (!payTo) throw new Error("STORE_PAY_TO is not set: refusing to buy. Set it to the store's testnet account; the payee is never taken from the store's 402 response.");
  const asset = env.X402_ASSET?.trim() || "CCD";
  const decimals = Number(env.X402_ASSET_DECIMALS ?? 6);
  if (!Number.isInteger(decimals) || decimals < 0) throw new Error(`X402_ASSET_DECIMALS must be a non-negative integer, got ${env.X402_ASSET_DECIMALS}`);
  const budgetAtomic = toAtomicUnits(env.AGENT_BUDGET_CCD?.trim() || "20", decimals);
  return { payTo, asset, budgetAtomic };
}

export class BuyRefused extends Error {
  constructor(readonly code: string, message: string) {
    super(`${code}: ${message}`);
    this.name = "BuyRefused";
  }
}

/**
 * Wraps a store so buy(productId):
 * 1. looks the product up in the catalogue and takes its priceAtomic (asset must match);
 * 2. refuses BUDGET_EXCEEDED if spent + price would pass the process budget;
 * 3. reserves the price, then buys with payTo and exactAmountAtomic pinned at signing time;
 * 4. releases the reservation only when nothing was signed and no tx hash came back.
 * A throw after the reservation keeps it (money may have moved: fail closed).
 */
export function guardedBuyer(store: GuardableStore, cfg: BuyGuardConfig) {
  let spent = 0n;
  return {
    get spentAtomic() { return spent; },
    get remainingAtomic() { return cfg.budgetAtomic - spent; },
    async buy(productId: string) {
      const catalog: any[] = await store.catalog();
      const p = Array.isArray(catalog) ? catalog.find((x) => x?.id === productId) : undefined;
      if (!p) throw new BuyRefused("UNKNOWN_PRODUCT", `${productId} is not in the store catalogue`);
      if (String(p.asset ?? "").toLowerCase() !== cfg.asset.toLowerCase()) throw new BuyRefused("ASSET_MISMATCH", `${productId} is priced in ${p.asset}, the agent pays ${cfg.asset}`);
      const priceAtomic = String(p.priceAtomic ?? "");
      if (!/^\d+$/.test(priceAtomic)) throw new BuyRefused("NO_PRICE", `${productId} has no integer priceAtomic in the catalogue`);
      const price = BigInt(priceAtomic);
      if (spent + price > cfg.budgetAtomic) {
        throw new BuyRefused("BUDGET_EXCEEDED", `${productId} costs ${price} atomic ${cfg.asset}; ${cfg.budgetAtomic - spent} of ${cfg.budgetAtomic} left this process`);
      }
      spent += price;
      const r = await store.buy(productId, { payTo: cfg.payTo, exactAmountAtomic: priceAtomic });
      if (!r?.txHash && !r?.signed) spent -= price;
      return r;
    }
  };
}
