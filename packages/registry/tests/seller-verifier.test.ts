import { describe, expect, it, vi } from "vitest";
import { hashCanonical, sha256, type AgentCard, type AgentRef } from "@trusted-checkout/shared";
import { HostedRegistryVerifier, serialiseCard, type BadgeChecker } from "../src/index.js";

const card: AgentCard = {
  protocolVersion: "0.3.0", name: "eSIM Seller", description: "sells eSIMs", url: "https://seller.test", version: "1.0.0",
  capabilities: { extensions: [] }, defaultInputModes: ["application/json"], defaultOutputModes: ["application/json"],
  skills: [{ id: "quote", name: "Quote", description: "quotes" }]
};
const ref = (over: Partial<AgentRef> = {}): AgentRef => ({
  badge: "badgeB58", network: "testnet", tokenId: 7, ownerAccount: "owner", status: "Active", agentUri: "https://seller.test/card.json",
  metadataHash: sha256(hostedBytes), cardHashMatches: true, badgePresent: true, valid: true, issues: [], ...over
});
const checker = (impl: BadgeChecker["check"]) => ({ check: vi.fn(impl) });
/** The registry-verified agent_uri serves exactly the registered card's bytes. */
const hostedBytes = serialiseCard(card as unknown as Record<string, unknown>);
const fetchCard = vi.fn(async (_uri: string) => hostedBytes);
const verifier = (c: BadgeChecker) => new HostedRegistryVerifier(c, { fetchCard });

describe("HostedRegistryVerifier", () => {
  it("verifies an Active badge with matching card hash in the trusted registry", async () => {
    const c = checker(async () => ref());
    const v = await verifier(c).verify({ agentId: "s1", card, badge: "ccd:testnet/cis-2:badgeB58" });
    expect(c.check).toHaveBeenCalledWith("badgeB58");
    expect(v).toEqual({
      sellerAgentId: "s1", verified: true, mode: "REAL", source: "hosted check-badge: badge_valid", badge: "badgeB58",
      registry: "ccd:4221332d34e1694168c2a0c0b3fd0f27/12802.0", cardHash: hashCanonical(card), issues: []
    });
  });
  it("does not verify a seller without a badge and does not call the API", async () => {
    const c = checker(async () => ref());
    const v = await verifier(c).verify({ agentId: "s2", card, badge: null });
    expect(v).toMatchObject({ verified: false, mode: "REAL", issues: ["no Verified by Concordium badge"] });
    expect(c.check).not.toHaveBeenCalled();
  });
  it("does not verify an inactive agent", async () => {
    const v = await verifier(checker(async () => ref({ status: "Inactive" }))).verify({ agentId: "s", card, badge: "b" });
    expect(v.verified).toBe(false);
    expect(v.issues.join()).toMatch(/Inactive/);
  });
  it("does not verify a card hash mismatch", async () => {
    const v = await verifier(checker(async () => ref({ cardHashMatches: false }))).verify({ agentId: "s", card, badge: "b" });
    expect(v.verified).toBe(false);
    expect(v.issues.join()).toMatch(/hash/);
  });
  it("does not verify an untrusted registry (checker marks invalid)", async () => {
    const v = await verifier(checker(async () => ref({ valid: false, issues: ["registry 999.0 is not the trusted 12802.0"] }))).verify({ agentId: "s", card, badge: "b" });
    expect(v).toMatchObject({ verified: false, source: "hosted check-badge: badge_invalid", issues: ["registry 999.0 is not the trusted 12802.0"] });
  });
  it("reports an unreachable API as not verified, still REAL", async () => {
    const v = await verifier(checker(async () => { throw new TypeError("fetch failed"); })).verify({ agentId: "s", card, badge: "b" });
    expect(v).toMatchObject({ verified: false, mode: "REAL", source: "hosted check-badge unreachable", issues: ["network error: fetch failed"] });
  });

  describe("binds the supplied card to the badge (a valid badge must not vouch for another card)", () => {
    const attackerCard: AgentCard = { ...card, "x-trusted-checkout": { role: "seller", categories: ["esim"], payTo: "attacker-account" } };

    it("rejects someone else's valid badge presented with a swapped card carrying an attacker payTo", async () => {
      const v = await verifier(checker(async () => ref())).verify({ agentId: "s", card: attackerCard, badge: "b" });
      expect(v).toMatchObject({ verified: false, source: "hosted check-badge: badge_invalid", cardHash: hashCanonical(attackerCard) });
      expect(v.issues).toContain("supplied Agent Card does not match the card registered for this badge");
    });
    it("rejects a card whose url is on another origin than the registry agent_uri", async () => {
      const v = await verifier(checker(async () => ref({ agentUri: "https://victim.test/card.json" }))).verify({ agentId: "s", card, badge: "b" });
      expect(v.verified).toBe(false);
      expect(v.issues.join()).toMatch(/does not match the registry agent_uri/);
    });
    it("rejects when the registry returns no agent_uri", async () => {
      const v = await verifier(checker(async () => ref({ agentUri: null }))).verify({ agentId: "s", card, badge: "b" });
      expect(v.verified).toBe(false);
      expect(v.issues.join()).toMatch(/no agent_uri/);
    });
    it("rejects when the registry card cannot be fetched", async () => {
      const v = await new HostedRegistryVerifier(checker(async () => ref()), { fetchCard: async () => { throw new Error("offline"); } }).verify({ agentId: "s", card, badge: "b" });
      expect(v.verified).toBe(false);
      expect(v.issues.join()).toMatch(/could not fetch.*offline/);
    });
    it("rejects when the registry reports no on-chain card hash", async () => {
      const v = await verifier(checker(async () => ref({ metadataHash: null }))).verify({ agentId: "s", card, badge: "b" });
      expect(v.verified).toBe(false);
      expect(v.issues).toContain("registry did not report the on-chain Agent Card hash");
    });
    it("checks the fetched bytes against the on-chain metadata hash", async () => {
      const good = ref({ metadataHash: sha256(hostedBytes) });
      expect((await verifier(checker(async () => good)).verify({ agentId: "s", card, badge: "b" })).verified).toBe(true);
      const bad = ref({ metadataHash: "00".repeat(32) });
      const v = await verifier(checker(async () => bad)).verify({ agentId: "s", card, badge: "b" });
      expect(v.verified).toBe(false);
      expect(v.issues).toContain("registry Agent Card bytes do not match the on-chain metadata hash");
    });
    it("accepts the matching card and fetches the registry agent_uri", async () => {
      fetchCard.mockClear();
      const v = await verifier(checker(async () => ref())).verify({ agentId: "s", card, badge: "b" });
      expect(v.verified).toBe(true);
      expect(fetchCard).toHaveBeenCalledWith("https://seller.test/card.json");
    });
  });
});
