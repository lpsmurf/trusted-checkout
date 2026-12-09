import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import type { Quote } from "@trusted-checkout/shared";
import {
  IdempotentSettlement, ReplayError, SimulatedSettlement, X402StoreSettlement, compareChallenge, createChallenge,
  decodeRequirements, ledgerKeys, ledgerSpent, makeSettlementFromEnv, type PaymentChallenge, type PaymentOutcome, type SettlementAdapter
} from "../src/index.js";

const NOW = new Date("2026-12-09T12:00:00.000Z");
const PAY_TO = "4UC8o4m8AgTxt5VBFMdLwMCwwJQVJwjesNzW7RPXkACynrULmd";
const TX = "a".repeat(64);

const quote = (over: Partial<Quote> = {}): Quote => ({
  quoteId: "q-1",
  sellerAgentId: "seller-1",
  productId: "esim-eu-5gb",
  category: "esim",
  description: "Europe eSIM 5 GB",
  price: { amount: 5_000_000, asset: "USDR", decimals: 6 },
  payTo: PAY_TO,
  expiresAt: "2026-12-09T12:10:00.000Z",
  ...over
});
const ch = (over: Partial<Quote> = {}, purchaseId = "p-1", key = "idem-1") => createChallenge(purchaseId, quote(over), key);
const SIGNED = { sender: "agent-acc", nonce: "7" };
/** A finalized PLT transfer of 5 USDR (or `tokenId`) from agent-acc nonce 7 to PAY_TO. */
const usdrTransfer = (tokenId: string | null = "USDR") => ({
  finalized: true, success: true, summaryType: "tokenUpdate", blockHash: "d".repeat(64), header: SIGNED,
  detail: { sender: "agent-acc", events: [{ tag: "TokenTransfer", ...(tokenId ? { tokenId } : {}), to: { type: "account", address: PAY_TO }, amount: { value: "5000000", decimals: 6 } }] }
});

class CountingAdapter implements SettlementAdapter {
  readonly mode = "SIMULATED" as const;
  calls = 0;
  inner = new SimulatedSettlement();
  async pay(c: PaymentChallenge, now: Date): Promise<PaymentOutcome> { this.calls++; return this.inner.pay(c, now); }
}

describe("createChallenge binding", () => {
  const base = ch();
  it("is deterministic", () => expect(ch().challengeHash).toBe(base.challengeHash));
  const variants: [string, PaymentChallenge][] = [
    ["payTo", ch({ payTo: PAY_TO.slice(0, -1) + "x" })],
    ["amount", ch({ price: { amount: 5_000_001, asset: "USDR", decimals: 6 } })],
    ["asset", ch({ price: { amount: 5_000_000, asset: "EURR", decimals: 6 } })],
    ["decimals", ch({ price: { amount: 5_000_000, asset: "USDR", decimals: 2 } })],
    ["quoteId", ch({ quoteId: "q-2" })],
    ["productId", ch({ productId: "esim-eu-10gb" })],
    ["quoteExpiresAt", ch({ expiresAt: "2026-12-09T12:10:01.000Z" })],
    ["purchaseId", ch({}, "p-2")],
    ["idempotencyKey", ch({}, "p-1", "idem-2")]
  ];
  for (const [field, v] of variants) it(`changes when ${field} changes`, () => expect(v.challengeHash).not.toBe(base.challengeHash));
  it("rejects non-integer amounts", () => expect(() => ch({ price: { amount: 1.5, asset: "USDR", decimals: 6 } })).toThrow());
});

describe("IdempotentSettlement", () => {
  it("replays the stored result and pays once", async () => {
    const a = new CountingAdapter();
    const s = new IdempotentSettlement(a);
    const r1 = await s.pay(ch(), NOW);
    const r2 = await s.pay(ch(), NOW);
    expect(a.calls).toBe(1);
    expect(r2).toEqual(r1);
    expect(r1.ok).toBe(true);
  });
  it("shares one in-flight payment for concurrent calls", async () => {
    const a = new CountingAdapter();
    const s = new IdempotentSettlement(a);
    const [r1, r2] = await Promise.all([s.pay(ch(), NOW), s.pay(ch(), NOW)]);
    expect(a.calls).toBe(1);
    expect(r2).toEqual(r1);
  });
  it("throws ReplayError for the same key with a different challenge", async () => {
    const a = new CountingAdapter();
    const s = new IdempotentSettlement(a);
    await s.pay(ch(), NOW);
    await expect(s.pay(ch({ price: { amount: 9_000_000, asset: "USDR", decimals: 6 } }), NOW)).rejects.toBeInstanceOf(ReplayError);
    expect(a.calls).toBe(1);
  });
  it("refuses an expired quote without calling the adapter", async () => {
    const a = new CountingAdapter();
    const r = await new IdempotentSettlement(a).pay(ch(), new Date("2026-12-09T12:10:00.001Z"));
    expect(r).toMatchObject({ ok: false, error: "QUOTE_EXPIRED", txHash: null, verifiedOnChain: false });
    expect(a.calls).toBe(0);
  });
  it("still replays a settled result after the quote expires", async () => {
    const a = new CountingAdapter();
    const s = new IdempotentSettlement(a);
    const r1 = await s.pay(ch(), NOW);
    expect(await s.pay(ch(), new Date("2026-12-10T00:00:00Z"))).toEqual(r1);
    expect(a.calls).toBe(1);
  });
  it("refuses a challenge edited after hashing", async () => {
    const a = new CountingAdapter();
    const r = await new IdempotentSettlement(a).pay({ ...ch(), amount: 1 }, NOW);
    expect(r).toMatchObject({ ok: false, error: "CHALLENGE_TAMPERED" });
    expect(a.calls).toBe(0);
  });
  it("does not store failures without a tx hash", async () => {
    let n = 0;
    const flaky: SettlementAdapter = { mode: "REAL", pay: async (c) => (n++ === 0
      ? { ok: false, mode: "REAL", purchaseId: c.purchaseId, amount: { amount: c.amount, asset: c.asset, decimals: c.decimals }, payTo: c.payTo, txHash: null, explorerUrl: null, verifiedOnChain: false, error: "STORE_UNREACHABLE" }
      : new SimulatedSettlement().pay(c, NOW)) };
    const s = new IdempotentSettlement(flaky);
    expect((await s.pay(ch(), NOW)).ok).toBe(false);
    expect((await s.pay(ch(), NOW)).ok).toBe(true);
    expect(n).toBe(2);
  });
  it("persists the ledger to a JSON file and reloads it", async () => {
    const path = join(mkdtempSync(join(tmpdir(), "settle-")), "ledger.json");
    const a = new CountingAdapter();
    const r1 = await new IdempotentSettlement(a, path).pay(ch(), NOW);
    expect(JSON.parse(readFileSync(path, "utf8"))["idem-1"].challengeHash).toBe(ch().challengeHash);
    const b = new CountingAdapter();
    const s2 = new IdempotentSettlement(b, path);
    expect(await s2.pay(ch(), NOW)).toEqual(r1);
    expect(b.calls).toBe(0);
    await expect(s2.pay(ch({ quoteId: "q-9" }), NOW)).rejects.toBeInstanceOf(ReplayError);
  });
});

describe("SimulatedSettlement", () => {
  it("is deterministic and clearly simulated", async () => {
    const c = ch();
    const r1 = await new SimulatedSettlement().pay(c, NOW);
    const r2 = await new SimulatedSettlement().pay(c, new Date("2030-01-01T00:00:00Z"));
    expect(r1).toEqual(r2);
    expect(r1).toMatchObject({ ok: true, mode: "SIMULATED", txHash: null, explorerUrl: null, verifiedOnChain: false, providerReceipt: null });
    expect(r1.reference).toBe(`sim-pay-${c.challengeHash.slice(0, 16)}`);
    expect(r1.amount).toEqual({ amount: 5_000_000, asset: "USDR", decimals: 6 });
  });
});

const TESTNET = "ccd:4221332d34e1694168c2a0c0b3fd0f27";
const required = (accepts: unknown[]) => Buffer.from(JSON.stringify({ x402Version: 2, resource: { url: "x" }, accepts })).toString("base64");
const fake402 = (accepts: unknown[]) => vi.fn(async () => new Response(JSON.stringify({}), { status: 402, headers: { "PAYMENT-REQUIRED": required(accepts) } })) as unknown as typeof fetch;
const good = { scheme: "exact", network: TESTNET, asset: "USDR", amount: "5000000", payTo: PAY_TO, maxTimeoutSeconds: 300 };

describe("X402StoreSettlement", () => {
  const mk = (fetchImpl: typeof fetch, payer = vi.fn(), verify = vi.fn()) =>
    ({ s: new X402StoreSettlement({ storeUrl: "https://store.test/", badge: "badge-1", fetchImpl, payer, verify }), payer, verify });

  for (const [what, accept] of [
    ["payTo", { ...good, payTo: "3kBx2h5Y2veb4hZgAJWPrr8RyQESKm5TjzF3ti1QQ4VSYLwK1G" }],
    ["amount", { ...good, amount: "6000000" }],
    ["asset", { ...good, asset: "EURR" }],
    ["network", { ...good, network: "ccd:9dd9ca4d19e9393877d2c44b70f89acb" }]
  ] as const) {
    it(`refuses CHALLENGE_MISMATCH on ${what} before signing`, async () => {
      const { s, payer, verify } = mk(fake402([accept]));
      const r = await s.pay(ch(), NOW);
      expect(r).toMatchObject({ ok: false, mode: "REAL", error: "CHALLENGE_MISMATCH", txHash: null, verifiedOnChain: false });
      expect(payer).not.toHaveBeenCalled();
      expect(verify).not.toHaveBeenCalled();
    });
  }

  it("sends the badge on the 402 probe and pays with a cap equal to the challenge", async () => {
    const fetchImpl = fake402([good]);
    const payer = vi.fn(async () => ({ status: 200, body: { fulfilmentCode: "TESTNET-ESIM-ABCD" }, txHash: TX, signed: SIGNED }));
    const verify = vi.fn(async () => usdrTransfer());
    const { s } = mk(fetchImpl, payer, verify);
    const r = await s.pay(ch(), NOW);
    const [url, init] = (fetchImpl as any).mock.calls[0];
    expect(url).toBe("https://store.test/orders/esim-eu-5gb");
    expect(init.method).toBe("POST");
    expect(init.headers["x-agent-badge"]).toBe("badge-1");
    expect(payer).toHaveBeenCalledWith({ productId: "esim-eu-5gb", asset: "USDR", maxAmountAtomic: "5000000", payTo: PAY_TO, exactAmountAtomic: "5000000" });
    expect(verify).toHaveBeenCalledWith(TX);
    expect(r).toMatchObject({ ok: true, mode: "REAL", txHash: TX, explorerUrl: `https://ccdexplorer.io/testnet/transaction/${TX}`, verifiedOnChain: true, providerReceipt: "TESTNET-ESIM-ABCD" });
  });

  it("reports a tx that failed on chain as not ok", async () => {
    const { s } = mk(fake402([good]), vi.fn(async () => ({ status: 200, body: {}, txHash: TX })), vi.fn(async () => ({ finalized: true, success: false, detail: "rejected" })));
    const r = await s.pay(ch(), NOW);
    expect(r.ok).toBe(false);
    expect(r.verifiedOnChain).toBe(false);
    expect(r.error).toMatch(/^TX_FAILED_ON_CHAIN/);
  });

  it("does not claim verification when the tx is not finalized yet", async () => {
    const { s } = mk(fake402([good]), vi.fn(async () => ({ status: 200, body: {}, txHash: TX })), vi.fn(async () => ({ finalized: false, success: false, detail: "not in a block yet" })));
    const r = await s.pay(ch(), NOW);
    expect(r).toMatchObject({ ok: false, verifiedOnChain: false, txHash: TX });
    expect(r.error).toMatch(/^NOT_YET_VERIFIED/);
  });

  const ccdCh = ch({ price: { amount: 5_000_000, asset: "CCD", decimals: 6 } });
  const ccdOffer = { ...good, asset: "CCD" };
  const transferTo = (to: string, amount: string, sender = "agent-acc", nonce = "7") =>
    vi.fn(async () => ({ finalized: true, success: true, summaryType: "transfer", blockHash: "d".repeat(64), header: { sender, nonce }, detail: { sender, transfer: { amount, to } } }));
  const paidFrom = (from: string, signed: { sender: string; nonce: string } | null = { sender: from, nonce: "7" }) =>
    vi.fn(async () => ({ status: 200, body: {}, txHash: TX, from, signed }));

  it("accepts a finalized CCD transfer from the agent to payTo for the exact amount", async () => {
    const { s } = mk(fake402([ccdOffer]), paidFrom("agent-acc"), transferTo(PAY_TO, "5000000"));
    expect(await s.pay(ccdCh, NOW)).toMatchObject({ ok: true, verifiedOnChain: true });
  });

  it("refuses PAYMENT_NOT_OURS for an older matching transfer (same sender/recipient/amount, other nonce)", async () => {
    const { s } = mk(fake402([ccdOffer]), paidFrom("agent-acc", { sender: "agent-acc", nonce: "8" }), transferTo(PAY_TO, "5000000", "agent-acc", "7"));
    const r = await s.pay(ccdCh, NOW);
    expect(r).toMatchObject({ ok: false, verifiedOnChain: false, txHash: TX });
    expect(r.error).toMatch(/^PAYMENT_NOT_OURS: on-chain nonce 7 is not the signed nonce 8/);
  });

  it("refuses PAYMENT_NOT_OURS when the payer reports no signed payment, or the header is unreadable", async () => {
    const a = await mk(fake402([ccdOffer]), paidFrom("agent-acc", null), transferTo(PAY_TO, "5000000")).s.pay(ccdCh, NOW);
    expect(a.error).toMatch(/^PAYMENT_NOT_OURS: the payer did not report/);
    const noHeader = vi.fn(async () => ({ finalized: true, success: true, summaryType: "transfer", detail: { sender: "agent-acc", transfer: { amount: "5000000", to: PAY_TO } } }));
    const b = await mk(fake402([ccdOffer]), paidFrom("agent-acc"), noHeader).s.pay(ccdCh, NOW);
    expect(b).toMatchObject({ ok: false, verifiedOnChain: false });
    expect(b.error).toMatch(/^PAYMENT_NOT_OURS: could not read the transaction header/);
  });

  it("asset identity: a token transfer of another token, or a CCD transfer, does not pay a USDR challenge", async () => {
    const usdr = ch(); // USDR challenge
    const eurr = await mk(fake402([good]), paidFrom("agent-acc"), vi.fn(async () => usdrTransfer("EURR"))).s.pay(usdr, NOW);
    expect(eurr.error).toMatch(/^PAYMENT_MISMATCH_ON_CHAIN: no USDR transfer/);
    const noId = await mk(fake402([good]), paidFrom("agent-acc"), vi.fn(async () => usdrTransfer(null))).s.pay(usdr, NOW);
    expect(noId.error).toMatch(/^PAYMENT_MISMATCH_ON_CHAIN/);
    const ccdTx = await mk(fake402([good]), paidFrom("agent-acc"), transferTo(PAY_TO, "5000000")).s.pay(usdr, NOW);
    expect(ccdTx.error).toMatch(/^PAYMENT_MISMATCH_ON_CHAIN: transaction type transfer is not a USDR token transfer/);
  });

  it("asset identity: a CCD challenge only accepts transfer/transferWithMemo, never a tokenUpdate", async () => {
    const tok = await mk(fake402([ccdOffer]), paidFrom("agent-acc"), vi.fn(async () => usdrTransfer())).s.pay(ccdCh, NOW);
    expect(tok.error).toMatch(/^PAYMENT_MISMATCH_ON_CHAIN: transaction type tokenUpdate is not a CCD transfer/);
    const ok = await mk(fake402([ccdOffer]), paidFrom("agent-acc"), transferTo(PAY_TO, "5000000")).s.pay(ccdCh, NOW);
    expect(ok).toMatchObject({ ok: true, verifiedOnChain: true });
  });

  for (const [name, verify, from] of [
    ["another recipient", transferTo("someone-else", "5000000"), "agent-acc"],
    ["another amount", transferTo(PAY_TO, "4000000"), "agent-acc"],
    ["another sender", transferTo(PAY_TO, "5000000", "stranger"), "agent-acc"],
  ] as const) {
    it(`refuses a tx hash for ${name} (the store could name any finalized transfer)`, async () => {
      const { s } = mk(fake402([ccdOffer]), paidFrom(from), verify);
      const r = await s.pay(ccdCh, NOW);
      expect(r).toMatchObject({ ok: false, verifiedOnChain: false });
      expect(r.error).toMatch(/^PAYMENT_MISMATCH_ON_CHAIN: (recipient|amount|sender) /);
    });
  }

  it("returns STORE_REFUSED when a gate answers 403", async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ error: "forbidden", reason: "badge_invalid" }), { status: 403 })) as unknown as typeof fetch;
    const { s, payer } = mk(fetchImpl);
    const r = await s.pay(ch(), NOW);
    expect(r.error).toBe("STORE_REFUSED: HTTP 403 badge_invalid");
    expect(payer).not.toHaveBeenCalled();
  });

  it("decodes v1 body accepts and compares strictly", () => {
    const reqs = decodeRequirements(null, { accepts: [{ ...good, amount: undefined, maxAmountRequired: "5000000" }] });
    expect(compareChallenge(ch(), reqs)).toBeNull();
    expect(compareChallenge(ch(), [])).toMatch(/no USDR option/);
  });
});

describe("compareChallenge against the live store's 402", () => {
  // PAYMENT-REQUIRED captured from https://trusted-checkout-store.vercel.app/orders/esim-eu-5gb on 2026-12-09.
  const STORE = "37rqyzsRiXyfyeUGzSEo4S7aZ3ekTkddY14HnquqZdD6PydnHE";
  const live = Buffer.from(JSON.stringify({
    x402Version: 2,
    accepts: [{ scheme: "exact", network: "ccd:4221332d34e1694168c2a0c0b3fd0f27", amount: "8000000", asset: "CCD", payTo: STORE, maxTimeoutSeconds: 300, extra: { feePayer: STORE } }]
  })).toString("base64");
  const atlas = (over: Partial<Quote> = {}) => ch({ price: { amount: 8_000_000, asset: "CCD", decimals: 6 }, payTo: STORE, ...over });

  it("matches a CCD challenge to the store account for 8 CCD", () => {
    expect(compareChallenge(atlas(), decodeRequirements(live, null))).toBeNull();
  });
  it("matches CCD case-insensitively", () => {
    expect(compareChallenge(atlas({ price: { amount: 8_000_000, asset: "ccd", decimals: 6 } }), decodeRequirements(live, null))).toBeNull();
  });
  it("still refuses a challenge for another payTo (the old v2 Atlas fixture)", () => {
    expect(compareChallenge(atlas({ payTo: "4hs5rx4JjTRWuUwNGFTXTZcGKVrFtXKTjhAgNfkBy2ERkzBwVm" }), decodeRequirements(live, null))).toMatch(/payTo/);
  });
  it("still refuses a different amount", () => {
    expect(compareChallenge(atlas({ price: { amount: 7_000_000, asset: "CCD", decimals: 6 } }), decodeRequirements(live, null))).toMatch(/amount/);
  });
});

describe("makeSettlementFromEnv", () => {
  it("falls back to SIMULATED with a reason", () => {
    expect(makeSettlementFromEnv({}).adapter.mode).toBe("SIMULATED");
    const r = makeSettlementFromEnv({ SETTLEMENT_MODE: "real", STORE_URL: "https://s" });
    expect(r.adapter.mode).toBe("SIMULATED");
    expect(r.why).toMatch(/AGENT_BADGE/);
  });
  it("selects REAL when configured", () => {
    const r = makeSettlementFromEnv({ SETTLEMENT_MODE: "real", STORE_URL: "https://s", AGENT_BADGE: "b", AGENT_WALLET: "/nonexistent.export" });
    expect(r.adapter).toBeInstanceOf(X402StoreSettlement);
    expect(r.why).toMatch(/^REAL/);
  });
});

describe("ledger state across runs", () => {
  it("counts successful REAL payments in the window and lists used keys", async () => {
    const path = join(mkdtempSync(join(tmpdir(), "ledger-")), "ledger.json");
    const real = (amount: number) => ({ pay: async (c: PaymentChallenge) => ({ ok: true, mode: "REAL", purchaseId: c.purchaseId, amount: { amount, asset: "CCD", decimals: 6 }, payTo: c.payTo, txHash: TX, explorerUrl: null, verifiedOnChain: true }) , mode: "REAL" as const }) as unknown as SettlementAdapter;
    const ccd = (a: number) => ({ price: { amount: a, asset: "CCD", decimals: 6 } });
    await new IdempotentSettlement(real(8_000_000), path).pay(ch(ccd(8_000_000), "p-1", "k-1"), NOW);
    await new IdempotentSettlement(real(8_000_000), path).pay(ch(ccd(8_000_000), "p-2", "k-2"), NOW);
    expect(ledgerSpent(path, { mode: "REAL", asset: "CCD", since: new Date(NOW.getTime() - 3600_000) })).toBe(16_000_000);
    expect(ledgerSpent(path, { mode: "REAL", asset: "CCD", since: new Date(NOW.getTime() + 1) })).toBe(0);
    expect(ledgerSpent(path, { mode: "SIMULATED", asset: "CCD", since: new Date(0) })).toBe(0);
    expect([...ledgerKeys(path)].sort()).toEqual(["k-1", "k-2"]);
  });

  const outcome = (c: PaymentChallenge, over: Partial<PaymentOutcome>): PaymentOutcome =>
    ({ ok: false, mode: "REAL", purchaseId: c.purchaseId, amount: { amount: c.amount, asset: c.asset, decimals: 6 }, payTo: c.payTo, txHash: null, explorerUrl: null, verifiedOnChain: false, ...over }) as PaymentOutcome;
  const fixed = (over: Partial<PaymentOutcome>) => ({ mode: "REAL" as const, pay: async (c: PaymentChallenge) => outcome(c, over) }) as unknown as SettlementAdapter;
  const ccd = (a: number) => ({ price: { amount: a, asset: "CCD", decimals: 6 } });
  const since = new Date(0);

  it("reserves uncertain payments (tx hash, not confirmed) and frees only chain-confirmed failures", async () => {
    const path = join(mkdtempSync(join(tmpdir(), "ledger-")), "ledger.json");
    const tx = (n: number) => String(n).repeat(64);
    await new IdempotentSettlement(fixed({ txHash: tx(1), error: "NOT_YET_VERIFIED: not in a block yet" }), path).pay(ch(ccd(3_000_000), "p-1", "k-1"), NOW);
    await new IdempotentSettlement(fixed({ txHash: tx(2), error: "STORE_HTTP_500" }), path).pay(ch(ccd(4_000_000), "p-2", "k-2"), NOW);
    await new IdempotentSettlement(fixed({ txHash: tx(3), error: "TX_FAILED_ON_CHAIN: {}" }), path).pay(ch(ccd(5_000_000), "p-3", "k-3"), NOW);
    await new IdempotentSettlement(fixed({ txHash: null, error: "STORE_REFUSED: HTTP 403" }), path).pay(ch(ccd(6_000_000), "p-4", "k-4"), NOW);
    expect(ledgerSpent(path, { mode: "REAL", asset: "CCD", since })).toBe(7_000_000);
    const stored = JSON.parse(readFileSync(path, "utf8"));
    expect(stored["k-1"].settlement).toBe("uncertain");
    expect(stored["k-3"].settlement).toBe("failed_on_chain");
    expect(stored["k-4"]).toBeUndefined();
  });

  it("derives the state for entries written before it was recorded", async () => {
    const path = join(mkdtempSync(join(tmpdir(), "ledger-")), "ledger.json");
    const c = ch(ccd(2_000_000), "p-1", "k-1");
    const legacy = { "k-1": { challengeHash: c.challengeHash, result: outcome(c, { txHash: TX, error: "NOT_YET_VERIFIED: x" }), recordedAt: NOW.toISOString() } };
    (await import("node:fs")).writeFileSync(path, JSON.stringify(legacy));
    expect(ledgerSpent(path, { mode: "REAL", asset: "CCD", since })).toBe(2_000_000);
  });

  it("refuses TX_HASH_REUSED when a second purchase is reported with an already-recorded tx hash", async () => {
    const path = join(mkdtempSync(join(tmpdir(), "ledger-")), "ledger.json");
    const paid = fixed({ ok: true, txHash: TX, verifiedOnChain: true });
    const s = new IdempotentSettlement(paid, path);
    expect((await s.pay(ch(ccd(1_000_000), "p-1", "k-1"), NOW)).ok).toBe(true);
    const r2 = await s.pay(ch(ccd(1_000_000), "p-2", "k-2"), NOW);
    expect(r2).toMatchObject({ ok: false, verifiedOnChain: false, txHash: TX });
    expect(r2.error).toMatch(/^TX_HASH_REUSED: .* already recorded for k-1/);
    // also across runs (fresh instance reading the file), and the hash's money stays reserved
    const r3 = await new IdempotentSettlement(paid, path).pay(ch(ccd(1_000_000), "p-3", "k-3"), NOW);
    expect(r3.error).toMatch(/^TX_HASH_REUSED/);
    expect(new IdempotentSettlement(paid, path).lookup("k-1")?.ok).toBe(true);
  });

  it("an empty or missing ledger means nothing spent", () => {
    expect(ledgerSpent("/nonexistent/ledger.json", { mode: "REAL", asset: "CCD", since: new Date(0) })).toBe(0);
    expect(ledgerKeys("/nonexistent/ledger.json").size).toBe(0);
  });
});
