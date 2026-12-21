#!/usr/bin/env node
import { fileURLToPath } from "node:url";
import { dirname, join, resolve } from "node:path";
import { createCheckoutClient } from "./checkout-client.js";
import { toAtomicUnits } from "./guarded-buy.js";
import { runTransactionBot, type TransactionBotConfig } from "./transaction-bot.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../../..");
const execute = process.argv.includes("--execute");
const env = process.env;

if (execute && env.TX_BOT_ENABLED !== "yes") {
  throw new Error("refusing automatic transactions: set TX_BOT_ENABLED=yes and pass --execute");
}

const decimals = Number(env.X402_ASSET_DECIMALS ?? 6);
if (decimals !== 6) throw new Error("scheduled transaction bot requires CCD with exactly 6 decimals");
const asset = env.X402_ASSET?.trim() || "CCD";
if (asset !== "CCD") throw new Error("scheduled transaction bot is restricted to CCD on Concordium testnet");
const payTo = env.STORE_PAY_TO?.trim() || "";
const maxPerTxAtomic = toAtomicUnits(env.TX_BOT_MAX_PER_TX?.trim() || "25", decimals);
const rollingBudgetAtomic = toAtomicUnits(env.TX_BOT_24H_BUDGET?.trim() || "50", decimals);
if (maxPerTxAtomic > 25_000_000n) throw new Error("TX_BOT_MAX_PER_TX may lower but never exceed 25 CCD");
if (rollingBudgetAtomic > 50_000_000n) throw new Error("TX_BOT_24H_BUDGET may lower but never exceed 50 CCD");
// One canonical path is part of the wallet's concurrency boundary; it is intentionally not configurable.
const statePath = resolve(ROOT, "data/transaction-bot-state.local.json");
const categories = (env.TX_BOT_CATEGORIES ?? "esim,topup,gift_card").split(",").map((x) => x.trim()).filter(Boolean);

const badge = env.AGENT_BADGE?.trim() || "";
const payerAccount = env.AGENT_ACCOUNT?.trim() || "";
if (!badge || !payerAccount) throw new Error("AGENT_BADGE and AGENT_ACCOUNT are required");
const cfg: TransactionBotConfig = { badge, payerAccount, asset, payTo, maxPerTxAtomic, rollingBudgetAtomic, categories, execute, statePath };
const storeUrl = (env.STORE_URL ?? "https://trusted-checkout-store.vercel.app").replace(/\/$/, "");
const fetchJson = async (url: string, label: string) => {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${label} request failed with HTTP ${response.status}`);
  try { return await response.json(); }
  catch { throw new Error(`${label} returned invalid JSON`); }
};
const store = execute
  ? createCheckoutClient({
      storeUrl,
      badge,
      walletPath: env.AGENT_WALLET,
      account: env.AGENT_ACCOUNT,
      privateKey: env.AGENT_PRIVATE_KEY,
      grpcUrl: env.CONCORDIUM_NODE_URL,
      asset,
      maxAmountAtomic: maxPerTxAtomic.toString(),
      payTo
    })
  : {
      catalog: async () => fetchJson(`${storeUrl}/catalog`, "catalog"),
      grantStatus: async () => fetchJson(`${storeUrl}/grants/${encodeURIComponent(badge)}`, "grant status"),
      spendLog: async () => fetchJson(`${storeUrl}/agents/${encodeURIComponent(badge)}/spend`, "spend log"),
      buy: async () => { throw new Error("plan mode cannot sign transactions"); }
    };

const result = await runTransactionBot(store, cfg);
console.log(JSON.stringify(result, null, 2));
if (execute && result.status !== "paid") process.exitCode = 2;
