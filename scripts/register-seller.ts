/**
 * Registers a demo seller (Atlas eSIM or DriftMobile) in the Concordium Agent Registry (testnet)
 * so the trust router can check it live. Keys stay on this machine; the hosted MCP only builds
 * payloads. CheapSIM is never registered: it is the unverified seller of the demo.
 *
 *   SELLER_OWNER_WALLET=~/.concordium-testnet/store.export tsx scripts/register-seller.ts --seller=atlas-esim [--dry-run]
 *
 * Steps: registry-built card (badge extension) + our trust-router fields -> register (pins its hash)
 * -> find token id -> same card with the badge token -> pin it with setAgentURI -> write the exact
 * bytes to apps/store-api/public/sellers/<slug>/agent-card.json and record badge + card in
 * packages/trust-router/src/registered-sellers.json. Prints addresses, tx hashes and the badge only.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { createHash } from "node:crypto";
import { RegistryMcp, loadOwner, grpcClient, submitContractUpdate } from "@trusted-checkout/registry";
import { demoSellerCards } from "../packages/trust-router/src/demo-sellers.js";

const env = process.env;
const slug = process.argv.find((a) => a.startsWith("--seller="))?.slice(9);
const dryRun = process.argv.includes("--dry-run");
if (slug !== "atlas-esim" && slug !== "driftmobile") throw new Error("--seller=atlas-esim or --seller=driftmobile");
const STORE = env.STORE_ORIGIN ?? "https://trusted-checkout-store.vercel.app";
const agentUri = `${STORE}/sellers/${slug}/agent-card.json`;
const root = new URL("..", import.meta.url).pathname;
const PUBLIC_PATH = `${root}apps/store-api/public/sellers/${slug}/agent-card.json`;
const REGISTERED_PATH = `${root}packages/trust-router/src/registered-sellers.json`;

const base = demoSellerCards().find((s) => s.agentId === `seller:${slug}`)!;
const mcp = new RegistryMcp(env.AGENT_REGISTRY_MCP ?? "https://agent-registry-mcp.concordium.com/mcp", "testnet");
const sha = (s: string) => createHash("sha256").update(s).digest("hex");

/** Registry card (url = agent_uri, badge extension) plus the fields our router reads. */
function merged(built: string): { card: any; bytes: string; hash: string } {
  const c = JSON.parse(built);
  const card = {
    protocolVersion: base.card.protocolVersion,
    ...c,
    provider: { organization: base.card.provider!.organization, url: STORE },
    "x-trusted-checkout": base.card["x-trusted-checkout"],
  };
  const bytes = JSON.stringify(card, null, 2) + "\n";
  return { card, bytes, hash: sha(bytes) };
}

async function main() {
  const owner = dryRun && !env.SELLER_OWNER_WALLET
    ? { address: { address: env.SELLER_OWNER_ACCOUNT ?? "37rqyzsRiXyfyeUGzSEo4S7aZ3ekTkddY14HnquqZdD6PydnHE" } } as any
    : loadOwner({ walletPath: env.SELLER_OWNER_WALLET });
  const ownerB58: string = owner.address.address;
  const payTo = base.card["x-trusted-checkout"]?.payTo ?? "";
  const agentWallet = /^[1-9A-HJ-NP-Za-km-z]{50}$/.test(payTo) ? payTo : null;
  const identity = {
    name: base.card.name, description: base.card.description,
    skills: base.card.skills.map((s) => ({ id: s.id, name: s.name, description: s.description, tags: s.tags ?? [] })),
    agent_uri: agentUri, owner_account: ownerB58, agent_wallet: agentWallet,
  };

  const pre = merged((await mcp.call("build_agent_card", identity)).agent_card_json);
  console.log(`seller ${slug}: owner ${ownerB58}, agent_uri ${agentUri}, pre-mint card sha256 ${pre.hash}`);
  if (dryRun) {
    const reg = await mcp.call("build_register", { sender: ownerB58, agent_uri: agentUri, metadata_hash_hex: pre.hash });
    console.log("DRY_RUN: built register payload", JSON.stringify(reg).slice(0, 160), "… nothing signed or sent");
    return;
  }

  const client = grpcClient(env.CONCORDIUM_NODE_URL);
  const reg = await mcp.call("build_register", { sender: ownerB58, agent_uri: agentUri, metadata_hash_hex: pre.hash });
  const r1 = await submitContractUpdate(client, owner, reg);
  console.log("registered:", r1.txHash);

  let tokenId: number | undefined;
  for (let i = 0; i < 30 && tokenId === undefined; i++) {
    const owned: any = await mcp.call("agents_by_owner", { owner_account: ownerB58 }).catch(() => null);
    const list: any[] = owned?.agents ?? owned ?? [];
    tokenId = list.filter((a) => a.agent_uri === agentUri).sort((a, b) => Number(b.token_id) - Number(a.token_id))[0]?.token_id;
    if (tokenId === undefined) await new Promise((r) => setTimeout(r, 3000));
  }
  if (tokenId === undefined) throw new Error(`registered in ${r1.txHash} but the indexer has no token id yet; rerun the pin step by hand`);
  const [ci, cs] = (env.AGENT_REGISTRY_CONTRACT ?? "12802.0").split(".").map(Number);
  const badge: string = (await mcp.call("token_address", { contract_index: ci, contract_subindex: cs ?? 0, token_id: tokenId })).token_address;
  console.log("token id", tokenId, "badge", badge);

  const post = merged((await mcp.call("build_agent_card", { ...identity, token_id: tokenId })).agent_card_json);
  const setUri = await mcp.call("build_set_agent_uri", { token_id: tokenId, agent_uri: agentUri, metadata_hash_hex: post.hash, sender: ownerB58 });
  const r2 = await submitContractUpdate(client, owner, setUri);
  console.log("card hash pinned:", r2.txHash, "sha256", post.hash);

  mkdirSync(dirname(PUBLIC_PATH), { recursive: true });
  writeFileSync(PUBLIC_PATH, post.bytes);
  let registered: Record<string, unknown> = {};
  try { registered = JSON.parse(readFileSync(REGISTERED_PATH, "utf8")); } catch { /* first seller */ }
  registered[`seller:${slug}`] = { badge, tokenId, owner: ownerB58, registerTx: r1.txHash, pinTx: r2.txHash, card: post.card };
  writeFileSync(REGISTERED_PATH, JSON.stringify(registered, null, 2) + "\n");
  console.log(`wrote ${PUBLIC_PATH} and ${REGISTERED_PATH}; deploy the store, then check: badge ${badge}`);
}

main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
