import { hashCanonical } from "@trusted-checkout/shared";
import type { AgentCard, MerchantCategory, PurchaseRequest, Quote, SellerAgent } from "@trusted-checkout/shared";
import type { LocalRegistryEntry } from "./local-verifier.js";
import registered from "./registered-sellers.json" with { type: "json" };

/** Sellers registered on the testnet Agent Registry (scripts/register-seller.ts): badge + the exact card pinned on chain. */
export const REGISTERED_SELLERS = registered as unknown as Record<string, { badge: string; tokenId: number; owner: string; registerTx: string; pinTx: string; card: AgentCard }>;

const CCD = 1_000_000;
const QUOTE_TTL_MS = 10 * 60 * 1000;

/** The real store account on Concordium testnet (Atlas eSIM is the store's seller agent). */
export const ATLAS_PAY_TO = "37rqyzsRiXyfyeUGzSEo4S7aZ3ekTkddY14HnquqZdD6PydnHE";
/** Non-addresses on purpose: these demo sellers must never receive a real transfer. */
export const CHEAPSIM_PAY_TO = "SIMULATED-payto:cheapsim";
export const DRIFTMOBILE_PAY_TO = "SIMULATED-payto:driftmobile";

export const SELLER_IDS = {
  atlas: "seller:atlas-esim",
  cheapsim: "seller:cheapsim",
  driftmobile: "seller:driftmobile",
} as const;

function sellerCard(p: { name: string; description: string; url: string; categories: MerchantCategory[]; payTo: string; org: string }): AgentCard {
  return {
    protocolVersion: "0.3.0",
    name: p.name,
    description: p.description,
    url: p.url,
    version: "1.0.0",
    provider: { organization: p.org, url: p.url },
    capabilities: { streaming: false, extensions: [] },
    defaultInputModes: ["application/json"],
    defaultOutputModes: ["application/json"],
    skills: p.categories.map((c) => ({ id: `quote-${c}`, name: `Quote ${c}`, description: `Quotes and sells ${c} products`, tags: ["commerce", c] })),
    "x-trusted-checkout": { role: "seller", categories: [...p.categories], payTo: p.payTo },
  };
}

/** Registered sellers present their registry card and badge; CheapSIM is never registered. */
const withRegistration = (s: { agentId: string; name: string; badge: string | null; card: AgentCard }) => {
  const r = REGISTERED_SELLERS[s.agentId];
  return r ? { ...s, badge: r.badge, card: r.card } : s;
};

export const demoSellerCards = (): { agentId: string; name: string; badge: string | null; card: AgentCard }[] => [
  {
    agentId: SELLER_IDS.atlas,
    name: "Atlas eSIM",
    badge: null,
    card: sellerCard({
      name: "Atlas eSIM",
      description: "Seller agent for travel eSIMs, paid in CCD on Concordium testnet.",
      url: "https://trusted-checkout-store.vercel.app",
      categories: ["esim"],
      payTo: ATLAS_PAY_TO,
      org: "HFSP Labs",
    }),
  },
  {
    agentId: SELLER_IDS.cheapsim,
    name: "CheapSIM",
    badge: null,
    card: sellerCard({
      name: "CheapSIM",
      description: "Unregistered discount eSIM seller (demo: never verified).",
      url: "https://cheapsim.example",
      categories: ["esim"],
      payTo: CHEAPSIM_PAY_TO,
      org: "CheapSIM (demo)",
    }),
  },
  {
    agentId: SELLER_IDS.driftmobile,
    name: "DriftMobile",
    badge: null,
    card: sellerCard({
      name: "DriftMobile",
      description: "Registered eSIM and airtime seller (demo: raises its price at confirmation).",
      url: "https://trusted-checkout-store.vercel.app",
      categories: ["esim", "airtime"],
      payTo: DRIFTMOBILE_PAY_TO,
      org: "DriftMobile (demo)",
    }),
  },
].map(withRegistration);

/** Local registry entries derived at runtime from the cards (Atlas + DriftMobile; CheapSIM absent). */
export function demoRegistryEntries(): LocalRegistryEntry[] {
  return demoSellerCards()
    .filter((c) => c.agentId !== SELLER_IDS.cheapsim)
    .map((c) => ({ agentId: c.agentId, cardHash: hashCanonical(c.card), status: "Active" as const, badge: null, registry: "local-fixture" }));
}

export interface DemoSellerOptions {
  /** override Atlas prices (minor units) for scenarios */
  atlasQuoteOverride?: { amount?: number; confirmAmount?: number };
}

interface Offer { productId: string; description: string; amount: number }

function makeSeller(
  meta: { agentId: string; name: string; badge: string | null; card: AgentCard },
  offers: Partial<Record<MerchantCategory, Offer>>,
  confirmAmount: (q: Quote) => number,
): SellerAgent {
  const payTo = meta.card["x-trusted-checkout"]!.payTo!;
  const short = meta.agentId.replace(/^seller:/, "");
  return {
    agentId: meta.agentId,
    name: meta.name,
    card: meta.card,
    badge: meta.badge,
    async quote(req: PurchaseRequest, now: Date): Promise<Quote | null> {
      const offer = offers[req.category];
      if (!offer) return null;
      return {
        quoteId: `${short}-q-${now.getTime()}`,
        sellerAgentId: meta.agentId,
        productId: offer.productId,
        category: req.category,
        description: offer.description,
        price: { amount: offer.amount, asset: "CCD", decimals: 6 },
        payTo,
        expiresAt: new Date(now.getTime() + QUOTE_TTL_MS).toISOString(),
      };
    },
    async confirm(q: Quote, now: Date): Promise<Quote> {
      const amount = confirmAmount(q);
      if (amount === q.price.amount) return { ...q, price: { ...q.price } };
      return {
        ...q,
        quoteId: `${q.quoteId}-r${now.getTime()}`,
        price: { ...q.price, amount },
        expiresAt: new Date(now.getTime() + QUOTE_TTL_MS).toISOString(),
      };
    },
  };
}

/** Three deterministic demo sellers: Atlas (verified, 8 CCD), CheapSIM (unverified, 5 CCD), DriftMobile (7 → 11 CCD). */
export function createDemoSellers(opts: DemoSellerOptions = {}): SellerAgent[] {
  const [atlas, cheap, drift] = demoSellerCards();
  const atlasAmount = opts.atlasQuoteOverride?.amount ?? 8 * CCD;
  const atlasConfirm = opts.atlasQuoteOverride?.confirmAmount;
  const esim = (productId: string, description: string, amount: number): Offer => ({ productId, description, amount });
  return [
    makeSeller(atlas, { esim: esim("esim-eu-5gb", "Europe eSIM 5 GB / 30 days", atlasAmount) }, (q) => atlasConfirm ?? q.price.amount),
    makeSeller(cheap, { esim: esim("cheapsim-eu-5gb", "Europe eSIM 5 GB / 30 days", 5 * CCD) }, (q) => q.price.amount),
    makeSeller(
      drift,
      {
        esim: esim("drift-eu-5gb", "Europe eSIM 5 GB / 30 days", 7 * CCD),
        airtime: { productId: "drift-airtime-10", description: "Mobile airtime top-up 10 units", amount: 7 * CCD },
      },
      () => 11 * CCD,
    ),
  ];
}
