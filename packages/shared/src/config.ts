export const CONCORDIUM_TESTNET_CAIP2 = "ccd:4221332d34e1694168c2a0c0b3fd0f27";
/** CIS-8004 Agent Registry and CIS-8 on testnet, as reported by the hosted Agent Registry MCP check-badge `expected.contracts`. */
export const TESTNET_CIS8004 = "12802.0";
export const TESTNET_CIS8 = "12801.0";

export interface StoreConfig {
  network: string; // CAIP-2
  grpcHost: string;
  grpcPort: number;
  registryApi: string;
  trustedRegistry: string; // "<index>.<subindex>"
  payTo: string;
  asset: string; // "USDR", "EURR", "CCD", ...
  assetDecimals: number;
  facilitatorUrl: string | null;
  facilitatorAddress: string | null;
  facilitatorKey: string | null;
  spendCapDaily: number; // in human asset units
  grantTtlHours: number;
  sanctions: string[];
  identityProviders: number[];
  databaseUrl: string;
  databaseAuthToken: string | null;
}

export function loadConfig(env: Record<string, string | undefined> = process.env): StoreConfig {
  const grpc = (env.CONCORDIUM_NODE_URL ?? "grpc.testnet.concordium.com:20000").split(":");
  return {
    network: env.X402_NETWORK ?? CONCORDIUM_TESTNET_CAIP2,
    grpcHost: grpc[0],
    grpcPort: Number(grpc[1] ?? 20000),
    registryApi: env.AGENT_REGISTRY_API ?? "https://agent-registry-mcp.concordium.com",
    trustedRegistry: env.AGENT_REGISTRY_CONTRACT ?? TESTNET_CIS8004,
    payTo: env.X402_PAY_TO ?? "",
    asset: env.X402_ASSET ?? "USDR",
    assetDecimals: Number(env.X402_ASSET_DECIMALS ?? 6),
    facilitatorUrl: env.X402_FACILITATOR_URL || null,
    facilitatorAddress: env.FACILITATOR_ADDRESS || null,
    facilitatorKey: env.FACILITATOR_PRIVATE_KEY || null,
    spendCapDaily: Number(env.SPEND_CAP_DAILY ?? 50),
    grantTtlHours: Number(env.GRANT_TTL_HOURS ?? 24),
    sanctions: (env.SANCTIONS_SET ?? "CU,IR,KP,SY,RU,BY").split(",").map((s) => s.trim()).filter(Boolean),
    identityProviders: (env.IDENTITY_PROVIDERS ?? "0,1,2,3,4,5").split(",").map(Number),
    databaseUrl: env.DATABASE_URL ?? "file:./trusted-checkout.db",
    databaseAuthToken: env.DATABASE_AUTH_TOKEN || null
  };
}
