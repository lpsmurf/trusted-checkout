import { existsSync, mkdtempSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { TESTNET } from "../src/checkout-client.js";
import {
  loadBotState, runTransactionBot, saveBotState, selectNextProduct, validateCatalog,
  type BotProduct, type TransactionBotConfig, type TransactionBotState
} from "../src/transaction-bot.js";

const NOW = new Date("2026-12-18T12:00:00.000Z");
const TX = "a".repeat(64);
const VALID_GRANT = { valid: true, badge: "badge-1", agentWallet: "agent-account", expiresAt: "2026-12-19T12:00:00.000Z" };
const products: BotProduct[] = [
  { id: "esim-8", category: "esim", name: "eSIM", asset: "CCD", network: TESTNET, priceAtomic: "8000000", stock: 5 },
  { id: "topup-10", category: "topup", name: "Top-up", asset: "CCD", network: TESTNET, priceAtomic: "10000000", stock: 5 },
  { id: "gift-20", category: "gift_card", name: "Gift card", asset: "CCD", network: TESTNET, priceAtomic: "20000000", stock: 5 }
];

function tempState(): string { return join(mkdtempSync(join(tmpdir(), "tx-bot-")), "state.json"); }
function config(path = tempState(), over: Partial<TransactionBotConfig> = {}): TransactionBotConfig {
  return { badge: "badge-1", payerAccount: "agent-account", asset: "CCD", payTo: "store", maxPerTxAtomic: 25_000_000n, rollingBudgetAtomic: 50_000_000n, categories: ["esim", "topup", "gift_card"], execute: false, statePath: path, ...over };
}
function state(over: Partial<TransactionBotState> = {}): TransactionBotState {
  return { version: 2, cursor: 0, attempts: [], ...over };
}
function attempt(over: Partial<TransactionBotState["attempts"][number]> = {}): TransactionBotState["attempts"][number] {
  return {
    id: "00000000-0000-4000-8000-000000000001",
    at: NOW.toISOString(),
    productId: "esim-8",
    category: "esim",
    amountAtomic: "8000000",
    status: "paid",
    txHash: TX,
    ...over
  };
}
function store(
  response: any = { status: 200, txHash: TX, explorer: `https://explorer/${TX}`, signed: { sender: "agent", nonce: "1" } },
  grant: any = VALID_GRANT,
  spend: any[] = []
) {
  return {
    catalog: vi.fn(async () => products),
    grantStatus: vi.fn(async () => grant),
    spendLog: vi.fn(async () => spend),
    buy: vi.fn(async () => response)
  };
}

describe("transaction catalogue policy", () => {
  it("keeps only allow-listed, in-stock Concordium testnet products within the amount cap", () => {
    const raw = [
      ...products,
      { ...products[0], id: "mainnet", network: "ccd:mainnet" },
      { ...products[0], id: "other-asset", asset: "USDR" },
      { ...products[0], id: "free", priceAtomic: "0" },
      { ...products[0], id: "float", priceAtomic: "1.5" },
      { ...products[0], id: "sold-out", stock: 0 },
      { ...products[0], id: "too-large", priceAtomic: "26000000" },
      { ...products[0], id: "wrong-category", category: "donation" }
    ];
    expect(validateCatalog(raw, config())).toEqual(products);
  });

  it("rejects a non-array catalogue", () => {
    expect(() => validateCatalog({ products }, config())).toThrow(/not an array/);
  });

  it("rotates deterministically across transaction types and amounts", () => {
    expect(selectNextProduct(products, state({ cursor: 0 }), 50_000_000n).id).toBe("esim-8");
    expect(selectNextProduct(products, state({ cursor: 1 }), 50_000_000n).id).toBe("topup-10");
    expect(selectNextProduct(products, state({ cursor: 2 }), 50_000_000n).id).toBe("gift-20");
  });

  it("skips a product that does not fit the remaining rolling budget", () => {
    expect(selectNextProduct(products, state({ cursor: 2 }), 9_000_000n).id).toBe("esim-8");
    expect(() => selectNextProduct(products, state(), 7_000_000n)).toThrow(/budget exhausted/);
  });
});

describe("transaction bot execution", () => {
  it("plans one transaction without checking a grant, signing, or mutating state", async () => {
    const path = tempState();
    const s = store();
    const result = await runTransactionBot(s, config(path), NOW);
    expect(result).toMatchObject({ mode: "PLAN", status: "planned", selected: { id: "esim-8", priceAtomic: "8000000" }, txHash: null });
    expect(s.grantStatus).not.toHaveBeenCalled();
    expect(s.buy).not.toHaveBeenCalled();
    expect(existsSync(path)).toBe(false);
  });

  it("refuses execution when the eligibility grant is invalid and signs nothing", async () => {
    const s = store(undefined, { valid: false });
    const result = await runTransactionBot(s, config(tempState(), { execute: true }), NOW);
    expect(result).toMatchObject({ status: "refused", txHash: null });
    expect(result.detail).toMatch(/grant/);
    expect(s.buy).not.toHaveBeenCalled();
  });

  it("pins the configured payee and exact catalogue amount, then records a paid tx", async () => {
    const path = tempState();
    const s = store();
    const result = await runTransactionBot(s, config(path, { execute: true }), NOW);
    expect(s.buy).toHaveBeenCalledWith("esim-8", { payTo: "store", exactAmountAtomic: "8000000" });
    expect(result).toMatchObject({ status: "paid", txHash: TX, explorer: `https://explorer/${TX}` });
    expect(loadBotState(path, NOW)).toMatchObject({ cursor: 1, attempts: [{ status: "paid", amountAtomic: "8000000", txHash: TX }] });
  });

  it("selects a different type and amount on the next scheduled run", async () => {
    const path = tempState();
    await runTransactionBot(store(), config(path, { execute: true }), NOW);
    const firstSpend = [{ badge: "badge-1", decision: "allowed", productId: "esim-8", asset: "CCD", amount: "8000000", txHash: TX, ts: NOW.getTime() }];
    const second = await runTransactionBot(store({ status: 200, txHash: "b".repeat(64), signed: {} }, VALID_GRANT, firstSpend), config(path, { execute: true }), new Date(NOW.getTime() + 60_000));
    expect(second.selected).toMatchObject({ id: "topup-10", category: "topup", priceAtomic: "10000000" });
    expect(loadBotState(path, NOW)).toMatchObject({ cursor: 2, attempts: [{ status: "paid" }, { status: "paid", amountAtomic: "10000000" }] });
  });

  it("releases a reservation after an unsigned refusal and retries the same product later", async () => {
    const path = tempState();
    const s = store({ status: 403, reason: "spend_cap_exceeded", txHash: null, signed: null });
    const result = await runTransactionBot(s, config(path, { execute: true }), NOW);
    expect(result.status).toBe("refused");
    expect(loadBotState(path, NOW)).toMatchObject({ cursor: 0, attempts: [{ status: "refused", amountAtomic: "8000000" }] });
  });

  it("keeps money reserved when a payment was signed but confirmation is uncertain", async () => {
    const path = tempState();
    const result = await runTransactionBot(store({ status: 500, txHash: null, signed: { sender: "agent", nonce: "2" } }), config(path, { execute: true }), NOW);
    expect(result.status).toBe("uncertain");
    expect(loadBotState(path, NOW)).toMatchObject({ cursor: 1, attempts: [{ status: "uncertain", amountAtomic: "8000000" }] });
  });

  it("fails closed and records an uncertain reservation when the buy call throws", async () => {
    const path = tempState();
    const s = store();
    s.buy.mockRejectedValueOnce(new Error("network timeout"));
    await expect(runTransactionBot(s, config(path, { execute: true }), NOW)).rejects.toThrow("network timeout");
    const saved = loadBotState(path, NOW);
    expect(saved).toMatchObject({ cursor: 0, attempts: [{ status: "uncertain", amountAtomic: "8000000" }] });
    expect(saved.attempts[0]).toMatchObject({ status: "uncertain", detail: "network timeout" });
  });

  it("reconciles an uncertain local attempt only by exact transaction hash before signing again", async () => {
    const path = tempState();
    saveBotState(path, state({ cursor: 0, attempts: [attempt({ status: "uncertain", txHash: TX })] }));
    const remote = [{ badge: "badge-1", decision: "allowed", productId: "esim-8", asset: "CCD", amount: "8000000", txHash: TX, ts: NOW.getTime() }];
    const s = store({ status: 200, txHash: "b".repeat(64), signed: {} }, VALID_GRANT, remote);
    const result = await runTransactionBot(s, config(path, { execute: true }), NOW);
    expect(result.selected).toMatchObject({ id: "topup-10", priceAtomic: "10000000" });
    expect(s.buy).toHaveBeenCalledTimes(1);
    expect(loadBotState(path, NOW).attempts[0]).toMatchObject({ status: "paid", txHash: TX, detail: expect.stringMatching(/reconciled/) });
  });

  it("does not double-count a paid local attempt that is also present in the remote spend log", async () => {
    const path = tempState();
    saveBotState(path, state({ cursor: 1, attempts: [attempt()] }));
    const remote = [{ badge: "badge-1", decision: "allowed", productId: "esim-8", asset: "CCD", amount: "8000000", txHash: TX, ts: NOW.getTime() }];
    const result = await runTransactionBot(store({ status: 200, txHash: "b".repeat(64), signed: {} }, VALID_GRANT, remote), config(path, { execute: true, rollingBudgetAtomic: 20_000_000n }), NOW);
    expect(result.remainingBeforeAtomic).toBe("12000000");
    expect(result.selected?.id).toBe("topup-10");
  });

  it("counts all authoritative payments in the last 24 hours and refuses to exceed the rolling budget", async () => {
    const remote = [
      { badge: "badge-1", decision: "allowed", productId: "gift-20", asset: "CCD", amount: "20000000", txHash: "b".repeat(64), ts: NOW.getTime() },
      { badge: "badge-1", decision: "allowed", productId: "gift-20", asset: "CCD", amount: "20000000", txHash: "c".repeat(64), ts: NOW.getTime() - 1000 },
      { badge: "badge-1", decision: "allowed", productId: "topup-10", asset: "CCD", amount: "10000000", txHash: "d".repeat(64), ts: NOW.getTime() - 2000 }
    ];
    const s = store(undefined, VALID_GRANT, remote);
    await expect(runTransactionBot(s, config(tempState(), { execute: true }), NOW)).rejects.toThrow(/budget exhausted/);
    expect(s.buy).not.toHaveBeenCalled();
  });

  it("fails closed when the authoritative spend log has an invalid envelope", async () => {
    const s = store();
    s.spendLog.mockResolvedValueOnce({ error: "upstream unavailable" } as never);
    await expect(runTransactionBot(s, config(tempState(), { execute: true }), NOW)).rejects.toThrow(/spend log is not an array/);
    expect(s.buy).not.toHaveBeenCalled();
  });

  it("keeps a hashless uncertain attempt unresolved even when product, amount and time look similar", async () => {
    const path = tempState();
    saveBotState(path, state({ attempts: [attempt({ status: "uncertain", txHash: null })] }));
    const similar = [{ badge: "badge-1", decision: "allowed", productId: "esim-8", asset: "CCD", amount: "8000000", txHash: TX, ts: NOW.getTime() }];
    const s = store(undefined, VALID_GRANT, similar);
    const result = await runTransactionBot(s, config(path, { execute: true }), NOW);
    expect(result).toMatchObject({ status: "uncertain", selected: null, txHash: null });
    expect(s.buy).not.toHaveBeenCalled();
  });

  it("does not reconcile an exact hash when product identity disagrees", async () => {
    const path = tempState();
    saveBotState(path, state({ attempts: [attempt({ status: "uncertain", txHash: TX })] }));
    const wrongProduct = [{ badge: "badge-1", decision: "allowed", productId: "topup-10", asset: "CCD", amount: "8000000", txHash: TX, ts: NOW.getTime() }];
    const s = store(undefined, VALID_GRANT, wrongProduct);
    const result = await runTransactionBot(s, config(path, { execute: true }), NOW);
    expect(result.status).toBe("uncertain");
    expect(s.buy).not.toHaveBeenCalled();
  });

  it("rejects duplicate authoritative transaction hashes rather than counting them twice", async () => {
    const row = { badge: "badge-1", decision: "allowed", productId: "esim-8", asset: "CCD", amount: "8000000", txHash: TX, ts: NOW.getTime() };
    const s = store(undefined, VALID_GRANT, [row, { ...row }]);
    await expect(runTransactionBot(s, config(tempState(), { execute: true }), NOW)).rejects.toThrow(/duplicate transaction hashes/);
    expect(s.buy).not.toHaveBeenCalled();
  });

  it.each([
    ["wrong badge", { badge: "other", decision: "allowed", productId: "esim-8", asset: "CCD", amount: "8000000", txHash: TX, ts: NOW.getTime() }],
    ["wrong asset", { badge: "badge-1", decision: "allowed", productId: "esim-8", asset: "USDR", amount: "8000000", txHash: TX, ts: NOW.getTime() }],
    ["bad amount", { badge: "badge-1", decision: "allowed", productId: "esim-8", asset: "CCD", amount: "8.0", txHash: TX, ts: NOW.getTime() }],
    ["future timestamp", { badge: "badge-1", decision: "allowed", productId: "esim-8", asset: "CCD", amount: "8000000", txHash: TX, ts: NOW.getTime() + 6 * 60_000 }]
  ])("fails closed on an allowed spend row with %s", async (_label, row) => {
    const s = store(undefined, VALID_GRANT, [row]);
    await expect(runTransactionBot(s, config(tempState(), { execute: true }), NOW)).rejects.toThrow(/spend log entry/);
    expect(s.buy).not.toHaveBeenCalled();
  });

  it.each([
    ["wrong badge", { ...VALID_GRANT, badge: "other" }],
    ["wrong payer", { ...VALID_GRANT, agentWallet: "other" }],
    ["expired", { ...VALID_GRANT, expiresAt: NOW.toISOString() }],
    ["inside safety margin", { ...VALID_GRANT, expiresAt: new Date(NOW.getTime() + 9 * 60_000).toISOString() }]
  ])("refuses a grant with %s", async (_label, grant) => {
    const s = store(undefined, grant);
    const result = await runTransactionBot(s, config(tempState(), { execute: true }), NOW);
    expect(result.status).toBe("refused");
    expect(s.buy).not.toHaveBeenCalled();
  });

  it("plan mode uses authoritative rolling spend instead of reporting the full budget", async () => {
    const remote = [{ badge: "badge-1", decision: "allowed", productId: "gift-20", asset: "CCD", amount: "20000000", txHash: TX, ts: NOW.getTime() }];
    const result = await runTransactionBot(store(undefined, VALID_GRANT, remote), config(), NOW);
    expect(result).toMatchObject({ mode: "PLAN", status: "planned", remainingBeforeAtomic: "30000000" });
  });

  it("requires a pinned payee before even fetching the catalogue", async () => {
    const s = store();
    await expect(runTransactionBot(s, config(tempState(), { payTo: "" }), NOW)).rejects.toThrow(/STORE_PAY_TO/);
    expect(s.catalog).not.toHaveBeenCalled();
  });

  it("refuses concurrent or abandoned overlapping runs via an exclusive lock", async () => {
    const path = tempState();
    writeFileSync(`${path}.lock`, "busy");
    await expect(runTransactionBot(store(), config(path), NOW)).rejects.toThrow(/already running/);
  });
});

describe("persistent rolling budget state", () => {
  it("writes private state and reloads it", () => {
    const path = tempState();
    saveBotState(path, state({ cursor: 2, attempts: [attempt()] }));
    expect(JSON.parse(readFileSync(path, "utf8"))).toMatchObject({ version: 2, cursor: 2, attempts: [{ status: "paid", amountAtomic: "8000000" }] });
    expect(loadBotState(path, NOW)).toMatchObject({ cursor: 2, attempts: [{ status: "paid", amountAtomic: "8000000" }] });
  });

  it("keeps recent paid history for audit while budget enforcement uses a rolling 24-hour window", () => {
    const path = tempState();
    saveBotState(path, state({ cursor: 2, attempts: [attempt()] }));
    expect(loadBotState(path, new Date(NOW.getTime() + 24 * 60 * 60 * 1000))).toMatchObject({ cursor: 2, attempts: [{ status: "paid" }] });
  });

  it("does not silently reset corrupted state and risk spending twice", () => {
    const path = tempState();
    writeFileSync(path, "not-json");
    expect(() => loadBotState(path, NOW)).toThrow(/unreadable/);
  });

  it("fails closed if initialized state disappears", () => {
    const path = tempState();
    saveBotState(path, state({ attempts: [attempt({ status: "uncertain", txHash: null })] }));
    expect(existsSync(`${path}.initialized`)).toBe(true);
    unlinkSync(path);
    expect(() => loadBotState(path, NOW)).toThrow(/state is missing after initialization/);
  });

  it("fails closed if state is rolled back without its matching integrity marker", () => {
    const path = tempState();
    saveBotState(path, state({ cursor: 1, attempts: [attempt()] }));
    writeFileSync(path, JSON.stringify(state()) + "\n");
    expect(() => loadBotState(path, NOW)).toThrow(/integrity marker does not match/);
  });
});
