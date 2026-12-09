import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { validateAgentCard, agentCardHashes, hasConcordiumBadge } from "../src/index.js";

const bytes = readFileSync(new URL("../../../data/buyer-agent-card.json", import.meta.url), "utf8");
const card = JSON.parse(bytes);

describe("agent card validation", () => {
  it("accepts the registered buyer card, which carries the Concordium badge extension", () => {
    const r = validateAgentCard(card);
    expect(r.ok).toBe(true);
    if (r.ok) expect(hasConcordiumBadge(r.card)).toBe(true);
  });
  it.each([
    ["missing name", { ...card, name: "" }],
    ["bad url", { ...card, url: "ftp://x" }],
    ["no skills", { ...card, skills: [] }],
    ["extensions not array", { ...card, capabilities: { extensions: {} } }],
    ["not an object", [1, 2]]
  ])("rejects %s", (_n, bad) => { expect(validateAgentCard(bad).ok).toBe(false); });
  it("canonical hash ignores key order and whitespace; hosted-bytes hash does not", () => {
    const reordered = JSON.stringify(Object.fromEntries(Object.entries(card).reverse()));
    expect(agentCardHashes(reordered).canonical).toBe(agentCardHashes(bytes).canonical);
    expect(agentCardHashes(reordered).hostedBytes).not.toBe(agentCardHashes(bytes).hostedBytes);
  });
});
