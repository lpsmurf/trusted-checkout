import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { ConcordiumGRPCNodeClient, credentials } from "@concordium/web-sdk/nodejs";
import { loadConfig } from "@trusted-checkout/shared";
import { HostedBadgeChecker } from "@trusted-checkout/registry";
import { ConcordiumPresentationVerifier } from "@trusted-checkout/identity";
import { createPaywall } from "@trusted-checkout/payments";
import { StoreDb } from "@trusted-checkout/spend-log";
import { createApp } from "./app.js";
import { mockBadges, mockVerifier, mockPaywall } from "./mock.js";

/** Wires the real dependencies (testnet node, hosted registry, x402 facilitator, libSQL). */
export async function buildApp(env = process.env) {
  const cfg = loadConfig(env);
  const db = StoreDb.open(cfg.databaseUrl, cfg.databaseAuthToken);
  await db.migrate();
  const mock = env.MOCK_MODE === "1";
  const grpc = new ConcordiumGRPCNodeClient(cfg.grpcHost, cfg.grpcPort, credentials.createSsl());
  const publicDir = fileURLToPath(new URL("../public", import.meta.url));
  const cardFile = [new URL("../public/agent-card.json", import.meta.url), new URL("../../../agent-card/agent-card.json", import.meta.url)]
    .map((u) => fileURLToPath(u))
    .find((p) => existsSync(p));
  return {
    cfg,
    app: createApp({
      cfg,
      db,
      agentCard: env.AGENT_CARD_JSON ?? (cardFile ? readFileSync(cardFile, "utf8") : undefined),
      publicDir: existsSync(publicDir) ? publicDir : undefined,
      mode: mock ? "mock" : "testnet",
      badges: mock ? mockBadges : new HostedBadgeChecker(cfg.registryApi, cfg.network.endsWith("9dd9ca4d19e9393877d2c44b70f89acb") ? "mainnet" : "testnet", cfg.trustedRegistry),
      verifier: mock ? mockVerifier : new ConcordiumPresentationVerifier(grpc, "Testnet"),
      paywall: mock ? mockPaywall : (priceFor, onSettled) => createPaywall(cfg, priceFor, onSettled)
    })
  };
}
