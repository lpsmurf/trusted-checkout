import { ConcordiumGRPCNodeClient, credentials } from "@concordium/web-sdk/nodejs";
import { loadConfig } from "@trusted-checkout/shared";
import { HostedBadgeChecker } from "@trusted-checkout/registry";
import { ConcordiumPresentationVerifier } from "@trusted-checkout/identity";
import { createPaywall } from "@trusted-checkout/payments";
import { StoreDb } from "@trusted-checkout/spend-log";
import { createApp } from "./app.js";

const cfg = loadConfig();
const db = StoreDb.open(cfg.databaseUrl, cfg.databaseAuthToken);
await db.migrate();

const grpc = new ConcordiumGRPCNodeClient(cfg.grpcHost, cfg.grpcPort, credentials.createSsl());
const app = createApp({
  cfg,
  db,
  badges: new HostedBadgeChecker(cfg.registryApi, cfg.network.endsWith("9dd9ca4d19e9393877d2c44b70f89acb") ? "mainnet" : "testnet", cfg.trustedRegistry),
  verifier: new ConcordiumPresentationVerifier(grpc, "Testnet"),
  paywall: (priceFor, onSettled) => createPaywall(cfg, priceFor, onSettled)
});

const port = Number(process.env.PORT ?? 3001);
app.listen(port, () => console.log(`store-api on http://localhost:${port} (${cfg.network}, asset ${cfg.asset})`));
