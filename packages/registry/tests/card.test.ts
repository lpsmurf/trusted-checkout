import { describe, it, expect } from "vitest";
import { buildAgentCard, serialiseCard, sha256Hex, normaliseBadge } from "../src/index.js";

const input = { name: "Shopper", description: "d", url: "https://store.example", skills: [{ id: "buy", name: "Buy", description: "buys" }] };

describe("agent card", () => {
  it("serialises to stable bytes, so the hosted file matches the on-chain hash", () => {
    const a = serialiseCard(buildAgentCard(input));
    const b = serialiseCard(buildAgentCard({ ...input }));
    expect(a).toBe(b);
    expect(a.endsWith("\n")).toBe(true);
    expect(sha256Hex(a)).toMatch(/^[0-9a-f]{64}$/);
  });

  it("changes the hash when the card changes (tamper detection)", () => {
    const a = sha256Hex(serialiseCard(buildAgentCard(input)));
    const b = sha256Hex(serialiseCard(buildAgentCard({ ...input, description: "evil" })));
    expect(a).not.toBe(b);
  });

  it("carries the badge extension once registered", () => {
    const ext = { uri: "https://docs.concordium.com/a2a-extensions/concordium-badge/v1" };
    const card = buildAgentCard({ ...input, badgeExtension: ext }) as any;
    expect(card.capabilities.extensions).toEqual([ext]);
  });
});

describe("normaliseBadge", () => {
  it("accepts a bare badge or a CAIP-style id", () => {
    expect(normaliseBadge("  abc123 ")).toBe("abc123");
    expect(normaliseBadge("ccd:4221332d34e1694168c2a0c0b3fd0f27/cis-2:abc123")).toBe("abc123");
  });
});
