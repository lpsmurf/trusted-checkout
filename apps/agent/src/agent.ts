import { Agent } from "@mastra/core/agent";
import { createTool } from "@mastra/core/tools";
import { MCPClient } from "@mastra/mcp";
import { z } from "zod";
import { createCheckoutClient } from "./checkout-client.js";
import { BuyRefused, buyGuardFromEnv, guardedBuyer } from "./guarded-buy.js";

export async function buildShopper(env: Record<string, string | undefined> = process.env) {
  // Payee and process budget come from configuration; refuse to start without STORE_PAY_TO.
  const guard = buyGuardFromEnv(env);
  const store = createCheckoutClient({
    storeUrl: env.STORE_URL ?? "http://localhost:3001",
    badge: env.AGENT_BADGE ?? "",
    walletPath: env.AGENT_WALLET,
    account: env.AGENT_ACCOUNT,
    privateKey: env.AGENT_PRIVATE_KEY,
    grpcUrl: env.CONCORDIUM_NODE_URL,
    asset: guard.asset,
    payTo: guard.payTo
  });
  // Every buy is pinned to payTo and the catalogue priceAtomic, within the per-process budget.
  const buyer = guardedBuyer(store, guard);

  const listCatalog = createTool({
    id: "list_catalog",
    description: "List the store's digital goods (gift cards, mobile top-ups, eSIMs) with prices in the payment asset.",
    inputSchema: z.object({}),
    execute: async () => store.catalog()
  });

  const checkEligibility = createTool({
    id: "check_eligibility",
    description: "Check whether this agent's owner has a valid eligibility grant (proved 18+ and non-sanctioned nationality).",
    inputSchema: z.object({}),
    execute: async () => store.grantStatus()
  });

  const buyProduct = createTool({
    id: "buy_product",
    description:
      "Buy one product by id. Pays automatically over x402 on Concordium testnet with a fee-sponsored transfer. Returns the fulfilment code and the transaction link, or a refusal reason.",
    inputSchema: z.object({ productId: z.string() }),
    execute: async ({ productId }: { productId: string }) => {
      try {
        return await buyer.buy(productId);
      } catch (e) {
        if (e instanceof BuyRefused) return { status: 0, refused: e.code, reason: e.message };
        throw e;
      }
    }
  });

  const spendLog = createTool({
    id: "spend_log",
    description: "Show this agent's spend log at the store (allowed and refused attempts).",
    inputSchema: z.object({}),
    execute: async () => store.spendLog()
  });

  // The hosted Concordium Agent Registry MCP: lets the agent check its own (or another agent's) badge.
  const mcp = new MCPClient({
    servers: { registry: { url: new URL(env.AGENT_REGISTRY_MCP ?? "https://agent-registry-mcp.concordium.com/mcp") } }
  });
  const registryTools = await mcp.listTools().catch(() => ({}));
  const keep = Object.fromEntries(Object.entries(registryTools).filter(([k]) => /check_badge|get_badge_json|verify_agent_card|agent_of/.test(k)));

  const agent = new Agent({
    id: "hfsp-trusted-shopper",
    name: "HFSP Trusted Shopper",
    instructions: `You are a shopping agent for HFSP Labs' store. Your Verified by Concordium badge is ${env.AGENT_BADGE}.
Rules:
- Before buying, list the catalogue and pick the cheapest product that meets the user's request and budget. Never exceed the budget.
- Buy exactly one product per request unless told otherwise.
- If the store refuses (403), report the reason code and what the owner must do (e.g. eligibility_missing: prove eligibility in the buyer web app). Do not retry refused purchases.
- After a purchase, report the product, price, fulfilment code (testnet mock) and the CCDExplorer link.`,
    model: env.AGENT_MODEL ?? "anthropic/claude-sonnet-5-5",
    tools: { listCatalog, checkEligibility, buyProduct, spendLog, ...keep }
  });

  return { agent, store, mcp };
}
