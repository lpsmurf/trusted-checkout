import { describe, it, expect, beforeEach } from "vitest";
import { StoreDb } from "../src/index.js";

let db: StoreDb;
beforeEach(async () => { db = StoreDb.open(":memory:"); await db.migrate(); });

const row = (o: Partial<Parameters<StoreDb["append"]>[0]> = {}) => ({
  badge: "b1", orderId: null, productId: "esim-eu-5gb", decision: "allowed" as const, reason: null,
  amount: "8000000", asset: "USDR", txHash: "tx1", proofHash: null, ts: Date.now(), ...o
});

describe("challenges", () => {
  it("can be used once, only by the badge it was issued to", async () => {
    await db.saveChallenge("c1", "b1");
    expect(await db.consumeChallenge("c1", "b2")).toBe(false);
    expect(await db.consumeChallenge("c1", "b1")).toBe(true);
    expect(await db.consumeChallenge("c1", "b1")).toBe(false);
  });
});

describe("spend log", () => {
  it("counts only settled, allowed spend in the last 24h towards the cap", async () => {
    await db.append(row());
    await db.append(row({ decision: "refused", reason: "spend_cap_exceeded", amount: null, txHash: null }));
    await db.append(row({ txHash: null }));
    await db.append(row({ ts: Date.now() - 25 * 3600_000 }));
    await db.append(row({ badge: "b2" }));
    expect(await db.spentLast24h("b1")).toBe(8000000n);
  });

  it("returns entries for one agent, newest first", async () => {
    await db.append(row({ productId: "a" }));
    await db.append(row({ productId: "b" }));
    const log = await db.spendFor("b1");
    expect(log.map((e) => e.productId)).toEqual(["b", "a"]);
  });
});

describe("migration", () => {
  it("is idempotent and keeps agent_wallet on grants", async () => {
    await db.migrate();
    const g = { id: "g1", badge: "b1", statement: "s", presentationHash: "h", challenge: "c", createdAt: 1, expiresAt: Date.now() + 1000, agentWallet: "W" };
    await db.saveGrant(g);
    expect((await db.latestGrant("b1"))?.agentWallet).toBe("W");
  });
});
