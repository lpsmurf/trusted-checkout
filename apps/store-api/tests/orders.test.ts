import { describe, it, expect, beforeEach } from "vitest";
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
const agents: Record<string, Partial<AgentRef>> = {
  [GOOD]: { valid: true, status: "Active", cardHashMatches: true },
  Inactive1: { valid: false, status: "Revoked", cardHashMatches: true },
  Tampered1: { valid: false, status: "Active", cardHashMatches: false },
  Foreign1: { valid: false, status: "Active", cardHashMatches: true, issues: ["registry ccd:x:1.0 is not the trusted 12802.0"] }
};
const badges: BadgeChecker = {
  async check(badge) {
    const a = agents[badge] ?? { valid: false, status: null, cardHashMatches: false };
    return { badge, network: "testnet", tokenId: 1, ownerAccount: OWNER, agentUri: null, badgePresent: true, issues: [], ...a } as AgentRef;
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
