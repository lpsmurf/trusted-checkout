import { describe, expect, it, vi } from "vitest";
import { hashCanonical, type AgentCard, type AgentRef } from "@trusted-checkout/shared";
import { HostedRegistryVerifier, type BadgeChecker } from "../src/index.js";

const card: AgentCard = {
  protocolVersion: "0.3.0", name: "eSIM Seller", description: "sells eSIMs", url: "https://seller.test", version: "1.0.0",
  capabilities: { extensions: [] }, defaultInputModes: ["application/json"], defaultOutputModes: ["application/json"],
  skills: [{ id: "quote", name: "Quote", description: "quotes" }]
};
const ref = (over: Partial<AgentRef> = {}): AgentRef => ({
  badge: "badgeB58", network: "testnet", tokenId: 7, ownerAccount: "owner", status: "Active", agentUri: "https://seller.test/card.json",
  cardHashMatches: true, badgePresent: true, valid: true, issues: [], ...over
});
const checker = (impl: BadgeChecker["check"]) => ({ check: vi.fn(impl) });

describe("HostedRegistryVerifier", () => {
  it("verifies an Active badge with matching card hash in the trusted registry", async () => {
    const c = checker(async () => ref());
    const v = await new HostedRegistryVerifier(c).verify({ agentId: "s1", card, badge: "ccd:testnet/cis-2:badgeB58" });
    expect(c.check).toHaveBeenCalledWith("badgeB58");
    expect(v).toEqual({
      sellerAgentId: "s1", verified: true, mode: "REAL", source: "hosted check-badge: badge_valid", badge: "badgeB58",
      registry: "ccd:4221332d34e1694168c2a0c0b3fd0f27/12802.0", cardHash: hashCanonical(card), issues: []
    });
  });
  it("does not verify a seller without a badge and does not call the API", async () => {
    const c = checker(async () => ref());
    const v = await new HostedRegistryVerifier(c).verify({ agentId: "s2", card, badge: null });
    expect(v).toMatchObject({ verified: false, mode: "REAL", issues: ["no Verified by Concordium badge"] });
    expect(c.check).not.toHaveBeenCalled();
  });
  it("does not verify an inactive agent", async () => {
    const v = await new HostedRegistryVerifier(checker(async () => ref({ status: "Inactive" }))).verify({ agentId: "s", card, badge: "b" });
    expect(v.verified).toBe(false);
    expect(v.issues.join()).toMatch(/Inactive/);
  });
  it("does not verify a card hash mismatch", async () => {
    const v = await new HostedRegistryVerifier(checker(async () => ref({ cardHashMatches: false }))).verify({ agentId: "s", card, badge: "b" });
    expect(v.verified).toBe(false);
    expect(v.issues.join()).toMatch(/hash/);
  });
  it("does not verify an untrusted registry (checker marks invalid)", async () => {
    const v = await new HostedRegistryVerifier(checker(async () => ref({ valid: false, issues: ["registry 999.0 is not the trusted 12802.0"] }))).verify({ agentId: "s", card, badge: "b" });
    expect(v).toMatchObject({ verified: false, source: "hosted check-badge: badge_invalid", issues: ["registry 999.0 is not the trusted 12802.0"] });
  });
  it("reports an unreachable API as not verified, still REAL", async () => {
    const v = await new HostedRegistryVerifier(checker(async () => { throw new TypeError("fetch failed"); })).verify({ agentId: "s", card, badge: "b" });
    expect(v).toMatchObject({ verified: false, mode: "REAL", source: "hosted check-badge unreachable", issues: ["network error: fetch failed"] });
  });
});
