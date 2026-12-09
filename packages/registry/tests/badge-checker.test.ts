import { describe, expect, it } from "vitest";
import { HostedBadgeChecker } from "../src/index.js";

const body = (cis8004: string) => ({
  badge_valid: true,
  on_chain: { owner_account: "owner", status: "Active", agent_uri: "https://x/agent-card.json" },
  checks: { hash_matches_on_chain: true, badge_present: true },
  expected: { contracts: { cis8004 } },
  issues: []
});
const stub = (b: unknown) => (async () => new Response(JSON.stringify(b), { status: 200 })) as typeof fetch;

describe("HostedBadgeChecker trusted registry", () => {
  for (const reported of ["ccd:testnet:12802.0", "ccd:testnet:12802,0", "12802,0"]) {
    it(`accepts ${reported}`, async () => {
      const r = await new HostedBadgeChecker("https://api", "testnet", "12802.0", 0, stub(body(reported))).check("b");
      expect(r.valid).toBe(true);
    });
  }
  it("rejects another registry", async () => {
    const r = await new HostedBadgeChecker("https://api", "testnet", "12802.0", 0, stub(body("ccd:testnet:999,0"))).check("b");
    expect(r.valid).toBe(false);
  });
});
