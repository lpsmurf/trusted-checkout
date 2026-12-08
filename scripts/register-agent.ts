/**
 * Registers the Trusted Checkout shopping agent in the Concordium Agent Registry (testnet)
 * and gives it a Verified by Concordium badge. Keys stay on this machine; the hosted MCP only
 * builds payloads.
 *
 *   OWNER_WALLET=./owner.export AGENT_CARD_URL=https://<store>/agent-card.json pnpm register-agent
 *
 * Steps: build card -> register (mint CIS-8004 agent, pin card hash) -> rebuild card with the
 * badge token -> pin the new hash with setAgentURI -> write agent-card/agent-card.json.
 * Deploy that exact file at AGENT_CARD_URL, then run with CHECK_ONLY=1 to confirm the badge.
 */
import { writeFileSync } from "node:fs";
import { RegistryMcp, loadOwner, grpcClient, submitContractUpdate } from "@trusted-checkout/registry";

const env = process.env;
const mcp = new RegistryMcp(env.AGENT_REGISTRY_MCP ?? "https://agent-registry-mcp.concordium.com/mcp", "testnet");
const cardUrl = env.AGENT_CARD_URL;
const CARD_PATH = new URL("../agent-card/agent-card.json", import.meta.url).pathname;
const PUBLIC_CARD_PATH = new URL("../apps/store-api/public/agent-card.json", import.meta.url).pathname;

const identity = {
  name: "HFSP Trusted Shopper",
  description:
    "Shopping agent that buys gift cards, mobile top-ups and eSIMs from the HFSP Labs store over x402 on Concordium. It only buys for an owner who proved, with a Concordium ID zero-knowledge proof, that they are 18+ and not a national of a sanctioned country. Every purchase is logged per agent.",
  skills: [
    { id: "catalog-browse", name: "Browse catalogue", description: "List digital goods and prices", tags: ["commerce"] },
    { id: "x402-purchase", name: "Buy with x402", description: "Pay with a fee-sponsored PLT transfer on Concordium", tags: ["x402", "payments"] }
  ]
};

async function main() {
  if (env.CHECK_ONLY && env.AGENT_BADGE) {
    console.log(JSON.stringify(await mcp.call("check_badge", { id: env.AGENT_BADGE }), null, 2));
    return;
  }
  if (!cardUrl) throw new Error("Set AGENT_CARD_URL to the public URL that will serve agent-card/agent-card.json");
  const owner = loadOwner({ walletPath: env.OWNER_WALLET, address: env.OWNER_ACCOUNT, privateKey: env.OWNER_PRIVATE_KEY });
  const ownerB58 = owner.address.address;
  const client = grpcClient(env.CONCORDIUM_NODE_URL);

  // 1. Pre-mint card and its hash
  const pre = await mcp.call("build_agent_card", { ...identity, agent_uri: cardUrl, owner_account: ownerB58, agent_wallet: env.AGENT_ACCOUNT ?? null });
  console.log("pre-mint card sha256", pre.metadata_hash_hex);

  // 2. Register: mints the CIS-8004 agent NFT to the owner
  const reg = await mcp.call("build_register", { sender: ownerB58, agent_uri: cardUrl, metadata_hash_hex: pre.metadata_hash_hex });
  const r1 = await submitContractUpdate(client, owner, reg);
  console.log("registered:", r1.txHash, `https://ccdexplorer.io/testnet/transaction/${r1.txHash}`);

  // 3. Find the new token id (newest agent of this owner)
  let tokenId: number | undefined;
  for (let i = 0; i < 20 && tokenId === undefined; i++) {
    const owned: any = await mcp.call("agents_by_owner", { owner_account: ownerB58 }).catch(() => null);
    const list: any[] = owned?.agents ?? owned ?? [];
    const match = list.filter((a) => a.agent_uri === cardUrl).sort((a, b) => Number(b.token_id) - Number(a.token_id))[0];
    tokenId = match?.token_id;
    if (tokenId === undefined) await new Promise((r) => setTimeout(r, 3000));
  }
  if (tokenId === undefined) throw new Error("Could not find the minted token id; check the indexer and rerun from step 4 with TOKEN_ID");
  const [ci, cs] = (env.AGENT_REGISTRY_CONTRACT ?? "12802.0").split(".").map(Number);
  const tokenAddr: any = await mcp.call("token_address", { contract_index: ci, contract_subindex: cs ?? 0, token_id: tokenId });
  const badge: string = tokenAddr.token_address;
  console.log("token id", tokenId, "badge", badge);

  // 4. Card with the badge filled in, pinned on chain
  const post = await mcp.call("build_agent_card", { ...identity, agent_uri: cardUrl, owner_account: ownerB58, agent_wallet: env.AGENT_ACCOUNT ?? null, token_id: tokenId });
  writeFileSync(CARD_PATH, post.agent_card_json);
  writeFileSync(PUBLIC_CARD_PATH, post.agent_card_json); // served byte-for-byte by the store
  const setUri = await mcp.call("build_set_agent_uri", { token_id: tokenId, agent_uri: cardUrl, metadata_hash_hex: post.metadata_hash_hex, sender: ownerB58 });
  const r2 = await submitContractUpdate(client, owner, setUri);
  console.log("card hash pinned:", r2.txHash);

  console.log(`\nDone. Wrote ${CARD_PATH} (sha256 ${post.metadata_hash_hex}).`);
  console.log(`Deploy it byte-for-byte at ${cardUrl}, set AGENT_BADGE=${badge}, then: CHECK_ONLY=1 AGENT_BADGE=${badge} pnpm register-agent`);
}

main().catch((e) => { console.error(e); process.exit(1); });
