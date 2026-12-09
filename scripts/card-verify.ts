/** npm run card:verify [-- path/to/card.json ...] : validate Agent Cards and print their hashes. */
import { readFileSync } from "node:fs";
import { validateAgentCard, agentCardHashes, hasConcordiumBadge } from "@trusted-checkout/registry";

const files = process.argv.slice(2).filter((a) => !a.startsWith("--"));
const targets = files.length ? files : ["data/buyer-agent-card.json", "apps/store-api/public/agent-card.json"];
let bad = 0;
for (const f of targets) {
  const bytes = readFileSync(f, "utf8");
  const r = validateAgentCard(JSON.parse(bytes));
  const h = agentCardHashes(bytes);
  if (!r.ok) { bad++; console.log(`✗ ${f}\n  ${r.errors.join("\n  ")}`); continue; }
  console.log(`✓ ${f}: "${r.card.name}"  badge extension: ${hasConcordiumBadge(r.card) ? "yes" : "no"}`);
  console.log(`  canonical sha256:    ${h.canonical}`);
  console.log(`  hosted-bytes sha256: ${h.hostedBytes}  (what CIS-8004 metadata_hash pins)`);
}
// Seller cards (demo agents)
const sellers = JSON.parse(readFileSync("data/seller-agent-cards.json", "utf8")) as { name: string; card: unknown }[];
for (const s of sellers) {
  const r = validateAgentCard(s.card);
  if (!r.ok) bad++;
  console.log(`${r.ok ? "✓" : "✗"} seller card ${s.name}${r.ok ? "" : ": " + r.errors.join("; ")}`);
}
process.exit(bad ? 1 : 0);
