/**
 * npm run register:dry-run : builds the CIS-8004 registration we would submit for a seller
 * agent card, WITHOUT signing or sending anything. With --online it asks the hosted Agent
 * Registry MCP server to build the exact payload (needs network; still nothing is sent).
 */
import { readFileSync } from "node:fs";
import { validateAgentCard, agentCardHashes, RegistryMcp } from "@trusted-checkout/registry";
import { TESTNET_CIS8004 } from "@trusted-checkout/shared";

const sellers = JSON.parse(readFileSync("data/seller-agent-cards.json", "utf8")) as { agentId: string; name: string; card: any }[];
const which = process.argv.find((a) => a.startsWith("--seller="))?.slice(9) ?? "seller:atlas-esim";
const s = sellers.find((x) => x.agentId === which);
if (!s) throw new Error(`unknown seller ${which}`);
const v = validateAgentCard(s.card);
if (!v.ok) { console.error(v.errors); process.exit(1); }
const bytes = JSON.stringify(s.card, null, 2) + "\n";
const hash = agentCardHashes(bytes).hostedBytes;
const agentUri = process.env.AGENT_CARD_URL ?? `${s.card.url.replace(/\/$/, "")}/sellers/${which.split(":")[1]}/agent-card.json`;
const owner = process.env.OWNER_ACCOUNT ?? "<owner account address>";
console.log(JSON.stringify({
  dryRun: true, network: "testnet", contract: TESTNET_CIS8004, entrypoint: "CIS-8004.register",
  sender: owner, agent_uri: agentUri, metadata_hash_hex: hash, cardName: s.name,
  note: "Host these exact card bytes at agent_uri before registering. Nothing was signed or sent."
}, null, 2));
if (process.argv.includes("--online")) {
  const mcp = new RegistryMcp(process.env.AGENT_REGISTRY_MCP ?? "https://agent-registry-mcp.concordium.com/mcp", "testnet");
  const built = await mcp.call("build_register", { sender: owner, agent_uri: agentUri, metadata_hash_hex: hash });
  console.log("hosted MCP build_register (not submitted):", JSON.stringify(built, null, 2));
}
process.exit(0);
