/**
 * Binds the registry's on-chain agent_wallet of our CIS-8004 agent to the agent's own paying account.
 * Two authorisations, both local: the agent key signs the 162-byte canonical message, the owner key
 * signs and submits the transaction. The hosted MCP only builds payloads; no key leaves this machine.
 *
 *   OWNER_WALLET=./owner.export AGENT_WALLET=./agent.export pnpm set-agent-wallet
 *   (or OWNER_ACCOUNT + OWNER_PRIVATE_KEY, AGENT_ACCOUNT + AGENT_PRIVATE_KEY; TOKEN_ID defaults to 2051)
 *   DRY_RUN=1 prints the plan without submitting.
 */
import { RegistryMcp, loadOwner, grpcClient, submitContractUpdate } from "@trusted-checkout/registry";

const env = process.env;
const mcp = new RegistryMcp(env.AGENT_REGISTRY_MCP ?? "https://agent-registry-mcp.concordium.com/mcp", "testnet");
const tokenId = Number(env.TOKEN_ID ?? 2051);

const toBytes = (hex: string) => Uint8Array.from(hex.match(/../g)!.map((b) => parseInt(b, 16)));
function findHex(o: any, len: number): string | undefined {
  if (typeof o === "string") return /^[0-9a-fA-F]+$/.test(o) && o.length === len * 2 ? o : undefined;
  if (o && typeof o === "object") for (const v of Object.values(o)) { const f = findHex(v, len); if (f) return f; }
}

async function main() {
  const owner = loadOwner({ walletPath: env.OWNER_WALLET, address: env.OWNER_ACCOUNT, privateKey: env.OWNER_PRIVATE_KEY });
  const agent = loadOwner({ walletPath: env.AGENT_WALLET, address: env.AGENT_ACCOUNT, privateKey: env.AGENT_PRIVATE_KEY });
  const ownerB58 = owner.address.address;
  const agentB58 = agent.address.address;

  const before: any = await mcp.call("agent_by_token_address", { token_address: env.AGENT_BADGE ?? "JyP9Twictrjsu9cE8DdaH" });
  if (Number(before.token_id) !== tokenId) throw new Error(`badge resolves to token ${before.token_id}, expected ${tokenId}`);
  if (before.owner_account !== ownerB58) throw new Error(`owner key is ${ownerB58} but on-chain owner is ${before.owner_account}`);
  console.log(`agent #${tokenId}: owner ${ownerB58}, agent_wallet now ${before.agent_wallet}, target ${agentB58}`);
  if (before.agent_wallet === agentB58) { console.log("already bound, nothing to do"); return; }

  const deadline = Date.now() + 10 * 60_000;
  const canon: any = await mcp.call("set_agent_wallet_canonical_bytes", { token_id: tokenId, new_wallet: agentB58, deadline_unix_ms: deadline });
  const msgHex = findHex(canon, 162);
  if (!msgHex) throw new Error(`no 162-byte canonical message in MCP answer: ${JSON.stringify(canon)}`);
  // Plain ed25519 over the raw bytes (no signMessage prefix), by the agent account key.
  const sigMap: any = await agent.signer.sign(toBytes(msgHex).buffer as ArrayBuffer);
  const sigHex: string = sigMap[0][0];
  if (sigHex.length !== 128) throw new Error("unexpected agent signature shape");

  const built: any = await mcp.call("build_set_agent_wallet", {
    token_id: tokenId, new_wallet: agentB58, deadline_unix_ms: deadline, signature_hex: sigHex, sender: ownerB58
  });
  if (env.DRY_RUN) { console.log("DRY_RUN: built payload", built.receive_name, built.contract_address); return; }
  const r = await submitContractUpdate(grpcClient(env.CONCORDIUM_NODE_URL), owner, built);
  console.log("setAgentWallet tx:", r.txHash, `https://ccdexplorer.io/testnet/transaction/${r.txHash}`);

  for (let i = 0; i < 20; i++) {
    const w: any = await mcp.call("get_agent_wallet", { token_id: tokenId });
    if (w.agent_wallet === agentB58) break;
    await new Promise((res) => setTimeout(res, 3000));
  }
  const after: any = await mcp.call("agent_by_token_address", { token_address: env.AGENT_BADGE ?? "JyP9Twictrjsu9cE8DdaH" });
  const badge: any = await mcp.call("check_badge", { id: env.AGENT_BADGE ?? "JyP9Twictrjsu9cE8DdaH" });
  console.log(JSON.stringify({ tx: r.txHash, agent_wallet: after.agent_wallet, bound: after.agent_wallet === agentB58, badge_valid: badge.badge_valid, issues: badge.issues }, null, 2));
  if (after.agent_wallet !== agentB58) throw new Error("agent_wallet not yet read back as the agent account; rerun the read-back later");
}

main().catch((e) => { console.error(e); process.exit(1); });
