import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import request from "supertest";
import type { RequestHandler } from "express";
import { loadConfig, type AgentRef } from "@trusted-checkout/shared";
import { StoreDb } from "@trusted-checkout/spend-log";
import type { BadgeChecker } from "@trusted-checkout/registry";
import type { PresentationVerifier } from "@trusted-checkout/identity";
import type { SettlementEvent } from "@trusted-checkout/payments";
import { createApp } from "../src/app.js";

const GOOD = "GoodBadge111";
const OWNER = "3psD65ouCpQPFATLbgCbuthkV1d1TKwKVqkkb85XpJeaF35A2s";
const AGENT = "4cPVgsgrmT5YQsL24eRRCvHRVn1ZVy6kbXc3xG7nq9gQVSdnea";
let owner = OWNER;
const agents: Record<string, Partial<AgentRef>> = {
  [GOOD]: { valid: true, status: "Active", cardHashMatches: true },
  Inactive1: { valid: false, status: "Revoked", cardHashMatches: true },
  Tampered1: { valid: false, status: "Active", cardHashMatches: false },
  Foreign1: { valid: false, status: "Active", cardHashMatches: true, issues: ["registry ccd:x:1.0 is not the trusted 12802.0"] }
};
const badges: BadgeChecker = {
  async check(badge) {
    const a = agents[badge] ?? { valid: false, status: null, cardHashMatches: false };
    return { badge, network: "testnet", tokenId: 1, ownerAccount: owner, agentUri: null, badgePresent: true, issues: [], ...a } as AgentRef;
  }
};
const verifier: PresentationVerifier = {
  async verify(json, challenge) {
    const p = JSON.parse(json);
    return p.ok && p.challenge === challenge ? { ok: true, presentationHash: "hash-" + challenge.slice(0, 6), accounts: [p.account ?? OWNER] } : { ok: false, reason: "bad", presentationHash: "x" };
  }
};

/** Fake x402: 402 without a payment header; with one, run the handler then "settle". */
const fakePaywall = (priceFor: (id: string) => string | null, onSettled: (e: SettlementEvent) => Promise<void>): RequestHandler =>
  async (req, res, next) => {
    const h = req.header("payment-signature");
    if (!h) { res.status(402).json({ x402Version: 2, accepts: [{ scheme: "exact", amount: priceFor(String(req.params.productId)) }] }); return; }
    const p = JSON.parse(Buffer.from(h, "base64").toString());
    res.on("finish", () => { void onSettled({ payer: p.payload.sender, nonce: String(p.payload.signedTransaction.header.nonce), txHash: "tx" + p.payload.signedTransaction.header.nonce, success: true }); });
    next();
  };

const payment = (nonce: number, sender = AGENT) => Buffer.from(JSON.stringify({ payload: { sender, signedTransaction: { header: { sender, nonce } } } })).toString("base64");

let db: StoreDb;
let app: ReturnType<typeof createApp>;
const cfg = { ...loadConfig({}), spendCapDaily: 20, payTo: "store" };

async function grant(badge = GOOD, agentWallet: string | null = AGENT, account?: string) {
  const c = await request(app).get("/grants/challenge").set("x-agent-badge", badge);
  return request(app).post("/grants").set("x-agent-badge", badge).send({ challenge: c.body.challenge, agentWallet, presentation: { ok: true, challenge: c.body.challenge, account } });
}

beforeEach(async () => {
  owner = OWNER;
  db = StoreDb.open(":memory:");
  await db.migrate();
  app = createApp({ cfg, db, badges, verifier, paywall: fakePaywall });
});

describe("gate before price", () => {
  it("refuses without a badge", async () => {
    const r = await request(app).post("/orders/esim-eu-5gb");
    expect(r.status).toBe(403);
    expect(r.body.reason).toBe("badge_missing");
  });

  it.each([
    ["Inactive1", "agent_inactive"],
    ["Tampered1", "card_hash_mismatch"],
    ["Foreign1", "untrusted_registry"],
    ["Unknown1", "badge_invalid"]
  ])("refuses badge %s with %s", async (badge, reason) => {
    const r = await request(app).post("/orders/esim-eu-5gb").set("x-agent-badge", badge);
    expect(r.status).toBe(403);
    expect(r.body.reason).toBe(reason);
  });

  it("refuses a valid agent with no eligibility grant, before any 402", async () => {
    const r = await request(app).post("/orders/esim-eu-5gb").set("x-agent-badge", GOOD);
    expect(r.status).toBe(403);
    expect(r.body.reason).toBe("eligibility_missing");
  });
});

describe("eligibility grants", () => {
  it("creates a grant from a valid presentation and stores no attributes", async () => {
    const r = await grant();
    expect(r.status).toBe(201);
    expect(r.body.statement).toContain("age>=18");
    const dump = await db.dumpAll();
    expect(dump).not.toMatch(/dob|nationality"|birth|firstName|lastName/i);
  });

  it("rejects a reused challenge", async () => {
    const c = await request(app).get("/grants/challenge").set("x-agent-badge", GOOD);
    const body = { challenge: c.body.challenge, presentation: { ok: true, challenge: c.body.challenge } };
    expect((await request(app).post("/grants").set("x-agent-badge", GOOD).send(body)).status).toBe(201);
    const again = await request(app).post("/grants").set("x-agent-badge", GOOD).send(body);
    expect(again.body.reason).toBe("challenge_unknown");
  });

  it("rejects an invalid proof", async () => {
    const c = await request(app).get("/grants/challenge").set("x-agent-badge", GOOD);
    const r = await request(app).post("/grants").set("x-agent-badge", GOOD).send({ challenge: c.body.challenge, presentation: { ok: false } });
    expect(r.body.reason).toBe("proof_invalid");
  });
});

describe("owner and payer binding", () => {
  it("refuses a proof from an account that is not the badge owner", async () => {
    const r = await grant(GOOD, AGENT, "3someoneElse");
    expect(r.status).toBe(403);
    expect(r.body.reason).toBe("owner_mismatch");
    expect((await request(app).get(`/grants/${GOOD}`)).body.valid).toBe(false);
  });

  it("rejects an invalid agentWallet with 400", async () => {
    const r = await grant(GOOD, "not-an-address");
    expect(r.status).toBe(400);
  });

  it("returns agentWallet on the grant", async () => {
    await grant();
    expect((await request(app).get(`/grants/${GOOD}`)).body.agentWallet).toBe(AGENT);
  });

  it("refuses a payer that is not the agent wallet, and does not settle", async () => {
    await grant();
    const r = await request(app).post("/orders/esim-eu-5gb").set("x-agent-badge", GOOD).set("payment-signature", payment(3, OWNER));
    expect(r.status).toBe(403);
    expect(r.body.reason).toBe("payer_mismatch");
    await new Promise((x) => setTimeout(x, 30));
    expect((await request(app).get(`/agents/${GOOD}/spend`)).body.some((e: any) => e.decision === "allowed")).toBe(false);
  });

  it("falls back to the owner account when no agentWallet was set", async () => {
    await grant(GOOD, null);
    const bad = await request(app).post("/orders/esim-eu-5gb").set("x-agent-badge", GOOD).set("payment-signature", payment(4, AGENT));
    expect(bad.body.reason).toBe("payer_mismatch");
    const ok = await request(app).post("/orders/esim-eu-5gb").set("x-agent-badge", GOOD).set("payment-signature", payment(5, OWNER));
    expect(ok.status).toBe(200);
  });
});

describe("paid order", () => {
  it("returns 402 for an eligible agent, then fulfils and logs after payment", async () => {
    await grant();
    const quote = await request(app).post("/orders/esim-eu-5gb").set("x-agent-badge", GOOD);
    expect(quote.status).toBe(402);
    expect(quote.body.accepts[0].amount).toBe("8000000");

    const paid = await request(app).post("/orders/esim-eu-5gb").set("x-agent-badge", GOOD).set("payment-signature", payment(7));
    expect(paid.status).toBe(200);
    expect(paid.body.fulfilmentCode).toMatch(/^TESTNET-ESIM-/);
    await new Promise((r) => setTimeout(r, 50));

    const log = await request(app).get(`/agents/${GOOD}/spend`);
    const allowed = log.body.find((e: any) => e.decision === "allowed");
    expect(allowed).toMatchObject({ orderId: paid.body.orderId, txHash: "tx7", amount: "8000000" });
    expect(allowed.proofHash).toMatch(/^hash-/);
  });

  it("enforces the daily spend cap", async () => {
    await grant();
    await request(app).post("/orders/esim-eu-5gb").set("x-agent-badge", GOOD).set("payment-signature", payment(1)); // 8
    await new Promise((r) => setTimeout(r, 30));
    await request(app).post("/orders/topup-nl-10").set("x-agent-badge", GOOD).set("payment-signature", payment(2)); // 18
    await new Promise((r) => setTimeout(r, 30));
    const r = await request(app).post("/orders/esim-eu-5gb").set("x-agent-badge", GOOD); // would be 26 > 20
    expect(r.status).toBe(403);
    expect(r.body.reason).toBe("spend_cap_exceeded");
  });

  it("logs refusals too", async () => {
    await request(app).post("/orders/esim-eu-5gb").set("x-agent-badge", GOOD);
    const log = await request(app).get(`/agents/${GOOD}/spend`);
    expect(log.body[0]).toMatchObject({ decision: "refused", reason: "eligibility_missing" });
  });
});

describe("error handler", () => {
  afterEach(() => vi.restoreAllMocks());
  const spies = () => (["error", "log", "warn", "info"] as const).map((m) => vi.spyOn(console, m).mockImplementation(() => {}));
  const logged = (ss: ReturnType<typeof spies>) => JSON.stringify(ss.flatMap((x) => x.mock.calls), (_k, v) => (typeof v === "bigint" ? String(v) : v));

  it("turns malformed JSON into 400 and never logs the body", async () => {
    const ss = spies();
    const r = await request(app).post("/grants").set("content-type", "application/json").send('{"presentation": "SECRET-DOB-19900101", ');
    expect(r.status).toBe(400);
    expect(r.body).toEqual({ error: "bad_request" });
    expect(JSON.stringify(r.body)).not.toContain("SECRET");
    expect(logged(ss)).not.toContain("SECRET-DOB");
  });

  it("turns an oversized body into 413", async () => {
    const ss = spies();
    const r = await request(app).post("/grants").set("content-type", "application/json").send(JSON.stringify({ presentation: "SECRET-DOB-".repeat(60_000) }));
    expect(r.status).toBe(413);
    expect(r.body).toEqual({ error: "payload_too_large" });
    expect(logged(ss)).not.toContain("SECRET-DOB");
  });
});

describe("daily cap under concurrency", () => {
  it("never accepts more orders than the cap allows", async () => {
    await grant();
    const rs = await Promise.all(Array.from({ length: 12 }, (_, i) => request(app).post("/orders/esim-eu-5gb").set("x-agent-badge", GOOD).set("payment-signature", payment(100 + i))));
    const accepted = rs.filter((r) => r.status === 200);
    expect(accepted.length).toBe(2); // 2 x 8 <= 20 < 3 x 8
    expect(rs.filter((r) => r.status !== 200).every((r) => r.status === 403 && r.body.reason === "spend_cap_exceeded")).toBe(true);
    await new Promise((r) => setTimeout(r, 50));
    expect(await db.spentLast24h(GOOD)).toBe(16000000n);
  });
});

describe("duplicate payments", () => {
  it("refuses a second order with the same payer and nonce with 409, settling once", async () => {
    await grant();
    expect((await request(app).post("/orders/esim-eu-5gb").set("x-agent-badge", GOOD).set("payment-signature", payment(42))).status).toBe(200);
    await new Promise((r) => setTimeout(r, 30));
    const dup = await request(app).post("/orders/esim-eu-5gb").set("x-agent-badge", GOOD).set("payment-signature", payment(42));
    expect(dup.status).toBe(409);
    expect(dup.body.reason).toBe("duplicate_payment");
    await new Promise((r) => setTimeout(r, 30));
    const allowed = (await request(app).get(`/agents/${GOOD}/spend`)).body.filter((e: any) => e.decision === "allowed");
    expect(allowed).toHaveLength(1);
  });

  it("settlement bookkeeping failures are caught and logged without bodies", async () => {
    await grant();
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(db, "settleOrder").mockRejectedValue(new Error("db down SECRET"));
    const r = await request(app).post("/orders/esim-eu-5gb").set("x-agent-badge", GOOD).set("payment-signature", payment(43));
    expect(r.status).toBe(200);
    await new Promise((x) => setTimeout(x, 30));
    expect(err).toHaveBeenCalled();
    expect(JSON.stringify(err.mock.calls)).not.toContain("SECRET");
    vi.restoreAllMocks();
  });
});

describe("grant binding", () => {
  it("a fresh grant works", async () => {
    expect((await grant()).status).toBe(201);
    expect((await request(app).get(`/grants/${GOOD}`)).body.valid).toBe(true);
    expect((await request(app).post("/orders/esim-eu-5gb").set("x-agent-badge", GOOD)).status).toBe(402);
  });

  it("refuses once the badge owner changes", async () => {
    await grant();
    owner = AGENT;
    const r = await request(app).post("/orders/esim-eu-5gb").set("x-agent-badge", GOOD);
    expect(r.status).toBe(403);
    expect(r.body.reason).toBe("grant_stale");
    expect((await request(app).get(`/grants/${GOOD}`)).body.valid).toBe(false);
  });

  it("refuses once the eligibility policy changes", async () => {
    await grant();
    const app2 = createApp({ cfg: { ...cfg, sanctions: [...cfg.sanctions, "ZZ"] }, db, badges, verifier, paywall: fakePaywall });
    const r = await request(app2).post("/orders/esim-eu-5gb").set("x-agent-badge", GOOD);
    expect(r.status).toBe(403);
    expect(r.body.reason).toBe("grant_stale");
    expect((await request(app2).get(`/grants/${GOOD}`)).body.valid).toBe(false);
  });
});

describe("badge input", () => {
  const long = "A".repeat(65);
  it("rejects over-long or malformed badges with 400 and logs nothing", async () => {
    for (const b of [long, "bad badge<x>"]) {
      const r = await request(app).post("/orders/esim-eu-5gb").set("x-agent-badge", b);
      expect(r.status).toBe(400);
      expect(r.body.error).toBe("bad_request");
      expect((await request(app).get("/grants/challenge").set("x-agent-badge", b)).status).toBe(400);
    }
    expect(await db.dumpAll()).not.toContain(long);
  });

  it("still accepts a CAIP-19 badge", async () => {
    const r = await request(app).get("/grants/challenge").set("x-agent-badge", `ccd:testnet/cis-2:${GOOD}`);
    expect(r.status).toBe(200);
  });
});
