/**
 * Deterministic end-to-end demo (no LLM), used for the video and as the smoke test:
 * catalogue -> eligibility status -> paid order over x402 (sponsored) -> spend log.
 *
 *   STORE_URL=... STORE_PAY_TO=... AGENT_BADGE=... AGENT_WALLET=./agent.export pnpm demo [productId]
 *
 * The payment is pinned to STORE_PAY_TO and the catalogue price, within AGENT_BUDGET_CCD (default 20).
 */
import { createCheckoutClient } from "../apps/agent/src/checkout-client.js";
import { buyGuardFromEnv, guardedBuyer } from "../apps/agent/src/guarded-buy.js";

const env = process.env;
const productId = process.argv[2] ?? "esim-eu-5gb";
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
const buyer = guardedBuyer(store, guard);

const step = (s: string) => console.log(`\n=== ${s}`);
step("Catalogue");
const cat: any[] = await store.catalog();
for (const p of cat) console.log(`${p.id.padEnd(18)} ${p.price.padStart(6)} ${p.asset}  ${p.name}`);
step(`Eligibility grant for ${env.AGENT_BADGE}`);
console.log(await store.grantStatus());
step(`Buying ${productId} (402 -> sponsored payment -> 200)`);
const r = await buyer.buy(productId);
console.log(r);
step("Spend log");
console.table((await store.spendLog()).slice(0, 5).map((e: any) => ({ decision: e.decision, reason: e.reason, amount: e.amount, tx: e.txHash?.slice(0, 16) })));
