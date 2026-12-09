import { describe, it, expect, beforeEach, vi } from "vitest";
import { createClient } from "@libsql/client";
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
  it("counts settled and recently reserved orders in the last 24h towards the cap", async () => {
    const raw = createClient({ url: ":memory:" });
    const d = new StoreDb(raw);
    await d.migrate();
    const ins = (id: string, status: string, age: number, badge = "b1", amount = "1000") =>
      raw.execute({ sql: "INSERT INTO orders (id, badge, product_id, amount, asset, status, payer, nonce, created_at) VALUES (?, ?, 'p', ?, 'A', ?, 'P', ?, ?)", args: [id, badge, amount, status, id, Date.now() - age] });
    await ins("settled", "fulfilled", 0);
    await ins("reserved", "awaiting_settlement", 60_000);
    await ins("stale-reservation", "awaiting_settlement", 20 * 60_000);
    await ins("failed", "payment_failed", 0);
    await ins("old", "fulfilled", 25 * 3600_000);
    await ins("other", "fulfilled", 0, "b2");
    expect(await d.spentLast24h("b1")).toBe(2000n);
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

describe("legacy grants", () => {
  it("ignores unexpired grants issued before owner/credential checks, after migrating an old table", async () => {
    const client = createClient({ url: ":memory:" });
    await client.execute(`CREATE TABLE eligibility_grants (
      id TEXT PRIMARY KEY, badge TEXT NOT NULL, statement TEXT NOT NULL, presentation_hash TEXT NOT NULL,
      challenge TEXT NOT NULL, created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL)`);
    await client.execute({ sql: "INSERT INTO eligibility_grants VALUES ('old', 'b1', 's', 'h', 'c', 1, ?)", args: [Date.now() + 3600_000] });
    const legacy = new StoreDb(client);
    await legacy.migrate();
    await legacy.migrate();
    expect(await legacy.latestGrant("b1")).toBeNull();
    await legacy.saveGrant({ id: "new", badge: "b1", statement: "s", presentationHash: "h2", challenge: "c2", createdAt: 2, expiresAt: Date.now() + 1000 });
    expect((await legacy.latestGrant("b1"))?.id).toBe("new");
  });
});

const order = (id: string, nonce: string | null, amount = "8000000", badge = "b1") => ({ id, badge, productId: "esim-eu-5gb", amount, asset: "USDR", payer: "P", nonce, fulfilmentCode: "c" });

describe("order reservation", () => {
  it("never reserves past the cap, even when called concurrently", async () => {
    const results = await Promise.all(Array.from({ length: 20 }, (_, i) => db.reserveOrder(order(`o${i}`, String(i)), "20000000")));
    expect(results.filter((r) => r === "reserved")).toHaveLength(2);
    expect(await db.spentLast24h("b1")).toBe(16000000n);
  });

  it("rejects a second order for the same payment as duplicate", async () => {
    expect(await db.reserveOrder(order("a", "7"), "100000000")).toBe("reserved");
    expect(await db.reserveOrder(order("b", "7"), "100000000")).toBe("duplicate");
    expect(await db.reserveOrder(order("c", null), "100000000")).toBe("reserved");
    expect(await db.reserveOrder(order("d", null), "100000000")).toBe("reserved");
  });

  it("settles once and returns the order; a second settle or fail is a no-op", async () => {
    await db.reserveOrder(order("a", "7"), "100000000");
    expect(await db.settleOrder("P", "7", "tx1")).toMatchObject({ id: "a", amount: "8000000" });
    expect(await db.settleOrder("P", "7", "tx2")).toBeNull();
    expect(await db.failOrder("P", "7")).toBeNull();
    expect(await db.ordersFor("P", "7")).toEqual([{ id: "a", status: "fulfilled", txHash: "tx1" }]);
  });

  it("with legacy duplicate rows, migrates with a warning and settle/fail touch one row each", async () => {
    const raw = createClient({ url: ":memory:" });
    await raw.execute(`CREATE TABLE orders (
      id TEXT PRIMARY KEY, badge TEXT NOT NULL, product_id TEXT NOT NULL, amount TEXT NOT NULL, asset TEXT NOT NULL,
      status TEXT NOT NULL, payer TEXT, nonce TEXT, tx_hash TEXT UNIQUE, fulfilment_code TEXT, created_at INTEGER NOT NULL)`);
    for (const id of ["d1", "d2"]) await raw.execute({ sql: "INSERT INTO orders VALUES (?, 'b1', 'p', '1', 'A', 'awaiting_settlement', 'P', '9', NULL, NULL, ?)", args: [id, Date.now()] });
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const legacy = new StoreDb(raw);
    await legacy.migrate();
    expect(warn.mock.calls.flat().join(" ")).toContain("orders_payer_nonce_unique");
    warn.mockRestore();
    expect(await legacy.failOrder("P", "9")).not.toBeNull();
    expect(await legacy.settleOrder("P", "9", "tx9")).not.toBeNull();
    const statuses = (await legacy.ordersFor("P", "9")).map((o) => o.status).sort();
    expect(statuses).toEqual(["fulfilled", "payment_failed"]);
  });
});

describe("grant binding", () => {
  it("stores and returns the owner account and policy digest", async () => {
    await db.saveGrant({ id: "g", badge: "b1", statement: "s", presentationHash: "h", challenge: "c", createdAt: 1, expiresAt: Date.now() + 1000, ownerAccount: "O", policyDigest: "D" });
    expect(await db.latestGrant("b1")).toMatchObject({ ownerAccount: "O", policyDigest: "D" });
  });

  it("ignores version 2 grants", async () => {
    const raw = createClient({ url: ":memory:" });
    const d = new StoreDb(raw);
    await d.migrate();
    await raw.execute({ sql: "INSERT INTO eligibility_grants (id, badge, statement, presentation_hash, challenge, created_at, expires_at, verification_version) VALUES ('v2', 'b1', 's', 'h', 'c', 1, ?, 2)", args: [Date.now() + 3600_000] });
    expect(await d.latestGrant("b1")).toBeNull();
  });
});
