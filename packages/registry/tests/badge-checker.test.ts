import { describe, expect, it } from "vitest";
import { HostedBadgeChecker, isPlausibleBadge } from "../src/index.js";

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

describe("HostedBadgeChecker hardening", () => {
  const counting = (make: () => Promise<Response>) => {
    const calls: RequestInit[] = [];
    const f = (async (_url: string, init: RequestInit) => { calls.push(init); return make(); }) as unknown as typeof fetch;
    return { f, calls };
  };

  it("rejects a response without the registry contract field", async () => {
    const { expected: _e, ...noContract } = body("12802.0");
    const r = await new HostedBadgeChecker("https://api", "testnet", "12802.0", 0, stub(noContract)).check("b");
    expect(r.valid).toBe(false);
    expect(r.issues.join(" ")).toContain("trusted");
  });

  it("passes a timeout signal and caches good answers", async () => {
    const { f, calls } = counting(async () => new Response(JSON.stringify(body("12802.0")), { status: 200 }));
    const c = new HostedBadgeChecker("https://api", "testnet", "12802.0", 60_000, f);
    await c.check("b");
    await c.check("b");
    expect(calls).toHaveLength(1);
    expect(calls[0].signal).toBeInstanceOf(AbortSignal);
  });

  it("does not cache HTTP errors or unparsable bodies", async () => {
    for (const make of [async () => new Response(JSON.stringify({ message: "down" }), { status: 503 }), async () => new Response("<html>", { status: 200 })]) {
      const { f, calls } = counting(make);
      const c = new HostedBadgeChecker("https://api", "testnet", "12802.0", 60_000, f);
      expect((await c.check("b")).valid).toBe(false);
      await c.check("b");
      expect(calls).toHaveLength(2);
    }
  });

  it("does not cache when fetch throws", async () => {
    let n = 0;
    const f = (async () => { n++; if (n === 1) throw new Error("timeout"); return new Response(JSON.stringify(body("12802.0")), { status: 200 }); }) as typeof fetch;
    const c = new HostedBadgeChecker("https://api", "testnet", "12802.0", 60_000, f);
    await expect(c.check("b")).rejects.toThrow("timeout");
    expect((await c.check("b")).valid).toBe(true);
  });

  it("caps the cache size, evicting the oldest entry", async () => {
    const { f, calls } = counting(async () => new Response(JSON.stringify(body("12802.0")), { status: 200 }));
    const c = new HostedBadgeChecker("https://api", "testnet", "12802.0", 60_000, f);
    for (let i = 0; i <= HostedBadgeChecker.MAX_CACHE; i++) await c.check(`b${i}`);
    expect((c as unknown as { cache: Map<string, unknown> }).cache.size).toBe(HostedBadgeChecker.MAX_CACHE);
    await c.check("b0"); // evicted: fetched again
    expect(calls).toHaveLength(HostedBadgeChecker.MAX_CACHE + 2);
  });
});

describe("isPlausibleBadge", () => {
  it("accepts base58 and demo ids, rejects long or odd strings", () => {
    expect(isPlausibleBadge("GoodBadge111")).toBe(true);
    expect(isPlausibleBadge("demo-agent")).toBe(true);
    expect(isPlausibleBadge("a".repeat(65))).toBe(false);
    expect(isPlausibleBadge("x<script>")).toBe(false);
    expect(isPlausibleBadge("")).toBe(false);
  });
});
