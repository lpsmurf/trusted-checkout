import type { SettlementAdapter } from "./challenge.js";
import { SimulatedSettlement } from "./simulated.js";
import { X402StoreSettlement } from "./x402-store.js";

type Env = Record<string, string | undefined>;

/**
 * SETTLEMENT_MODE=real plus STORE_URL, AGENT_BADGE and AGENT_WALLET (or AGENT_ACCOUNT +
 * AGENT_PRIVATE_KEY) gives X402StoreSettlement against the live store; anything else gives
 * SimulatedSettlement with `why` explaining the fallback. Wrap the result in IdempotentSettlement.
 */
export function makeSettlementFromEnv(env: Env = process.env): { adapter: SettlementAdapter; why: string } {
  if ((env.SETTLEMENT_MODE ?? "").toLowerCase() !== "real") {
    return { adapter: new SimulatedSettlement(), why: "SIMULATED: SETTLEMENT_MODE is not 'real'" };
  }
  const missing: string[] = [];
  if (!env.STORE_URL) missing.push("STORE_URL");
  if (!env.AGENT_BADGE) missing.push("AGENT_BADGE");
  if (!env.AGENT_WALLET && !(env.AGENT_ACCOUNT && env.AGENT_PRIVATE_KEY)) missing.push("AGENT_WALLET or AGENT_ACCOUNT+AGENT_PRIVATE_KEY");
  if (missing.length) {
    return { adapter: new SimulatedSettlement(), why: `SIMULATED: SETTLEMENT_MODE=real but missing ${missing.join(", ")}` };
  }
  const adapter = new X402StoreSettlement({
    storeUrl: env.STORE_URL!,
    badge: env.AGENT_BADGE!,
    walletPath: env.AGENT_WALLET,
    account: env.AGENT_ACCOUNT,
    privateKey: env.AGENT_PRIVATE_KEY,
    grpcUrl: env.CONCORDIUM_NODE_URL,
    network: env.X402_NETWORK
  });
  return { adapter, why: `REAL: x402 on Concordium testnet via ${env.STORE_URL}` };
}
