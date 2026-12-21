import { createHash, randomUUID } from "node:crypto";
import { closeSync, existsSync, fsyncSync, mkdirSync, openSync, readFileSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { TESTNET, type PaymentPins } from "./checkout-client.js";

export interface BotProduct {
  id: string;
  category: string;
  name?: string;
  asset: string;
  network: string;
  priceAtomic: string;
  stock?: number;
}

export interface TransactionStore {
  catalog(): Promise<unknown>;
  grantStatus(): Promise<any>;
  spendLog(): Promise<unknown>;
  buy(productId: string, pins?: PaymentPins): Promise<any>;
}

export type BotAttemptStatus = "pending" | "paid" | "refused" | "uncertain";
export interface BotAttempt {
  id: string;
  at: string;
  productId: string;
  category: string;
  amountAtomic: string;
  status: BotAttemptStatus;
  txHash: string | null;
  detail?: string;
}

export interface TransactionBotConfig {
  badge: string;
  payerAccount: string;
  asset: string;
  payTo: string;
  maxPerTxAtomic: bigint;
  rollingBudgetAtomic: bigint;
  categories: string[];
  execute: boolean;
  statePath: string;
}

export interface TransactionBotState {
  version: 2;
  cursor: number;
  attempts: BotAttempt[];
}

export interface TransactionBotResult {
  mode: "PLAN" | "EXECUTE";
  selected: Pick<BotProduct, "id" | "category" | "name" | "asset" | "priceAtomic"> | null;
  remainingBeforeAtomic: string;
  status: "planned" | "paid" | "refused" | "uncertain";
  txHash: string | null;
  explorer: string | null;
  detail?: string;
}

const DAY_MS = 24 * 60 * 60 * 1000;
const FUTURE_SKEW_MS = 5 * 60 * 1000;
const GRANT_SAFETY_MS = 10 * 60 * 1000;
const TX_HASH = /^[0-9a-f]{64}$/i;
const ATOMIC = /^(0|[1-9]\d*)$/;
const STATUSES = new Set<BotAttemptStatus>(["pending", "paid", "refused", "uncertain"]);

function emptyState(): TransactionBotState { return { version: 2, cursor: 0, attempts: [] }; }
function isObject(v: unknown): v is Record<string, unknown> { return !!v && typeof v === "object" && !Array.isArray(v); }
function stateHash(raw: string): string { return createHash("sha256").update(raw).digest("hex"); }

function validateAttempt(value: unknown, now: Date): BotAttempt {
  if (!isObject(value)) throw new Error("attempt is not an object");
  const atMs = typeof value.at === "string" ? Date.parse(value.at) : NaN;
  if (typeof value.id !== "string" || !/^[0-9a-f-]{36}$/i.test(value.id)) throw new Error("attempt id is invalid");
  if (!Number.isFinite(atMs) || atMs > now.getTime() + FUTURE_SKEW_MS) throw new Error("attempt timestamp is invalid or in the future");
  if (typeof value.productId !== "string" || !value.productId || typeof value.category !== "string" || !value.category) throw new Error("attempt product is invalid");
  if (typeof value.amountAtomic !== "string" || !/^[1-9]\d*$/.test(value.amountAtomic)) throw new Error("attempt amount is invalid");
  if (typeof value.status !== "string" || !STATUSES.has(value.status as BotAttemptStatus)) throw new Error("attempt status is invalid");
  if (value.txHash !== null && (typeof value.txHash !== "string" || !TX_HASH.test(value.txHash))) throw new Error("attempt txHash is invalid");
  if (value.detail !== undefined && typeof value.detail !== "string") throw new Error("attempt detail is invalid");
  return value as unknown as BotAttempt;
}

export function loadBotState(path: string, now: Date): TransactionBotState {
  if (!existsSync(path)) {
    if (existsSync(`${path}.initialized`)) throw new Error(`transaction bot state is missing after initialization: ${path}`);
    return emptyState();
  }
  try {
    const raw = readFileSync(path, "utf8");
    const marker = `${path}.initialized`;
    if (existsSync(marker) && readFileSync(marker, "utf8").trim() !== stateHash(raw)) throw new Error("state integrity marker does not match (loss or rollback detected)");
    const parsed: unknown = JSON.parse(raw);
    if (!isObject(parsed) || parsed.version !== 2 || !Number.isSafeInteger(parsed.cursor) || Number(parsed.cursor) < 0 || !Array.isArray(parsed.attempts)) {
      throw new Error("invalid state envelope");
    }
    const attempts = parsed.attempts.map((a) => validateAttempt(a, now));
    if (new Set(attempts.map((a) => a.id)).size !== attempts.length) throw new Error("duplicate attempt id");
    const historyCutoff = now.getTime() - 7 * DAY_MS;
    return {
      version: 2,
      cursor: Number(parsed.cursor),
      attempts: attempts.filter((a) => a.status === "pending" || a.status === "uncertain" || Date.parse(a.at) >= historyCutoff)
    };
  } catch (error) {
    throw new Error(`transaction bot state is unreadable: ${path}: ${(error as Error).message}`);
  }
}

export function saveBotState(path: string, state: TransactionBotState): void {
  mkdirSync(dirname(path), { recursive: true });
  const raw = JSON.stringify(state, null, 2) + "\n";
  const tmp = `${path}.${process.pid}.tmp`;
  const fd = openSync(tmp, "w", 0o600);
  try {
    writeFileSync(fd, raw, { encoding: "utf8" });
    fsyncSync(fd);
  } finally { closeSync(fd); }
  renameSync(tmp, path);
  const dirFd = openSync(dirname(path), "r");
  try { fsyncSync(dirFd); } finally { closeSync(dirFd); }

  const marker = `${path}.initialized`;
  const markerTmp = `${marker}.${process.pid}.tmp`;
  const markerFd = openSync(markerTmp, "w", 0o600);
  try { writeFileSync(markerFd, `${stateHash(raw)}\n`); fsyncSync(markerFd); } finally { closeSync(markerFd); }
  renameSync(markerTmp, marker);
  const markerDirFd = openSync(dirname(path), "r");
  try { fsyncSync(markerDirFd); } finally { closeSync(markerDirFd); }
}

export function validateCatalog(raw: unknown, cfg: Pick<TransactionBotConfig, "asset" | "maxPerTxAtomic" | "categories">): BotProduct[] {
  if (!Array.isArray(raw)) throw new Error("store catalogue is not an array");
  return raw.filter((p: any): p is BotProduct => {
    if (!p || typeof p.id !== "string" || typeof p.category !== "string" || typeof p.asset !== "string" || typeof p.network !== "string") return false;
    if (!/^[1-9]\d*$/.test(String(p.priceAtomic))) return false;
    if (p.network !== TESTNET || p.asset.toLowerCase() !== cfg.asset.toLowerCase()) return false;
    if (BigInt(p.priceAtomic) > cfg.maxPerTxAtomic || p.stock === 0) return false;
    return cfg.categories.includes(p.category);
  });
}

export function selectNextProduct(products: BotProduct[], state: TransactionBotState, budget: bigint): BotProduct {
  if (!products.length) throw new Error("no eligible testnet products within the configured transaction cap");
  for (let offset = 0; offset < products.length; offset++) {
    const candidate = products[(state.cursor + offset) % products.length];
    if (BigInt(candidate.priceAtomic) <= budget) return candidate;
  }
  throw new Error(`rolling budget exhausted: ${budget} atomic units remain`);
}

interface RemotePayment { productId: string; amountAtomic: string; txHash: string; ts: number }
function parseRemotePayments(raw: unknown, cfg: TransactionBotConfig, now: Date): RemotePayment[] {
  if (!Array.isArray(raw)) throw new Error("store spend log is not an array; refusing to sign");
  const cutoff = now.getTime() - DAY_MS;
  const payments = raw.flatMap((e: any, index): RemotePayment[] => {
    if (!isObject(e)) throw new Error(`store spend log entry ${index} is not an object; refusing to sign`);
    if (e.decision !== "allowed") return [];
    const ts = Number(e?.ts);
    if (e.badge !== cfg.badge || typeof e.productId !== "string" || !e.productId) throw new Error(`store spend log entry ${index} has the wrong badge or product; refusing to sign`);
    if (String(e.asset).toLowerCase() !== cfg.asset.toLowerCase()) throw new Error(`store spend log entry ${index} has the wrong asset; refusing to sign`);
    if (!ATOMIC.test(String(e.amount)) || typeof e.txHash !== "string" || !TX_HASH.test(e.txHash)) throw new Error(`store spend log entry ${index} has invalid payment fields; refusing to sign`);
    if (!Number.isFinite(ts) || ts > now.getTime() + FUTURE_SKEW_MS) throw new Error(`store spend log entry ${index} has an invalid timestamp; refusing to sign`);
    if (ts < cutoff) return [];
    return [{ productId: e.productId, amountAtomic: String(e.amount), txHash: e.txHash, ts }];
  });
  if (new Set(payments.map((p) => p.txHash)).size !== payments.length) throw new Error("store spend log contains duplicate transaction hashes; refusing to sign");
  return payments;
}

function reconcile(state: TransactionBotState, remote: RemotePayment[]): void {
  const claimed = new Set(state.attempts.filter((a) => a.status === "paid").map((a) => a.txHash).filter((x): x is string => !!x));
  for (const attempt of state.attempts.filter((a) => a.status === "pending" || a.status === "uncertain")) {
    // Product/amount/time similarity is not an identity. Only an exact transaction hash may
    // resolve an ambiguous signed attempt; hashless attempts require manual recovery.
    if (!attempt.txHash) continue;
    const match = remote.find((r) => !claimed.has(r.txHash) && r.txHash === attempt.txHash && r.productId === attempt.productId && r.amountAtomic === attempt.amountAtomic);
    if (match) {
      attempt.status = "paid";
      attempt.txHash = match.txHash;
      attempt.detail = "reconciled from authoritative store spend log";
      state.cursor += 1;
      claimed.add(match.txHash);
    }
  }
}

function validateGrant(grant: any, cfg: TransactionBotConfig, now: Date): boolean {
  if (!isObject(grant) || grant.valid !== true || grant.badge !== cfg.badge || grant.agentWallet !== cfg.payerAccount) return false;
  const expiry = typeof grant.expiresAt === "string" ? Date.parse(grant.expiresAt) : NaN;
  return Number.isFinite(expiry) && expiry >= now.getTime() + GRANT_SAFETY_MS;
}

function budgetUsed(state: TransactionBotState, remote: RemotePayment[], now: Date): bigint {
  const cutoff = now.getTime() - DAY_MS;
  const remoteHashes = new Set(remote.map((r) => r.txHash));
  let used = remote.reduce((sum, r) => sum + BigInt(r.amountAtomic), 0n);
  for (const a of state.attempts) {
    if (Date.parse(a.at) < cutoff) continue;
    if (a.status === "pending" || a.status === "uncertain") used += BigInt(a.amountAtomic);
    else if (a.status === "paid" && (!a.txHash || !remoteHashes.has(a.txHash))) used += BigInt(a.amountAtomic);
  }
  return used;
}

function lock(path: string): () => void {
  mkdirSync(dirname(path), { recursive: true });
  let fd: number;
  try { fd = openSync(`${path}.lock`, "wx", 0o600); }
  catch { throw new Error("transaction bot is already running or needs stale-lock recovery"); }
  writeFileSync(fd, `${process.pid}\n`, { encoding: "utf8" });
  return () => { try { closeSync(fd); } finally { try { unlinkSync(`${path}.lock`); } catch {} } };
}

export async function runTransactionBot(store: TransactionStore, cfg: TransactionBotConfig, now = new Date()): Promise<TransactionBotResult> {
  if (!cfg.payTo.trim()) throw new Error("STORE_PAY_TO is required; the bot never trusts a payee supplied by a 402 response");
  if (cfg.maxPerTxAtomic <= 0n || cfg.rollingBudgetAtomic <= 0n) throw new Error("transaction limits must be positive");

  const release = lock(cfg.statePath);
  try {
    const state = loadBotState(cfg.statePath, now);
    const products = validateCatalog(await store.catalog(), cfg);

    const remote = parseRemotePayments(await store.spendLog(), cfg, now);
    reconcile(state, remote);
    const unresolved = state.attempts.find((a) => a.status === "pending" || a.status === "uncertain");
    const used = budgetUsed(state, remote, now);
    const remaining = cfg.rollingBudgetAtomic > used ? cfg.rollingBudgetAtomic - used : 0n;

    if (!cfg.execute) {
      if (unresolved) return { mode: "PLAN", selected: null, remainingBeforeAtomic: remaining.toString(), status: "uncertain", txHash: unresolved.txHash, explorer: unresolved.txHash ? `https://ccdexplorer.io/testnet/transaction/${unresolved.txHash}` : null, detail: `unresolved attempt ${unresolved.id}; no transaction is safe to plan` };
      const selected = selectNextProduct(products, state, remaining);
      return { mode: "PLAN", selected: { id: selected.id, category: selected.category, name: selected.name, asset: selected.asset, priceAtomic: selected.priceAtomic }, remainingBeforeAtomic: remaining.toString(), status: "planned", txHash: null, explorer: null };
    }

    const grant = await store.grantStatus();
    if (!validateGrant(grant, cfg, now)) {
      return { mode: "EXECUTE", selected: null, remainingBeforeAtomic: "0", status: "refused", txHash: null, explorer: null, detail: "eligibility grant is missing, expired, or stale; no transaction was signed" };
    }

    if (unresolved) {
      saveBotState(cfg.statePath, state);
      return { mode: "EXECUTE", selected: null, remainingBeforeAtomic: "0", status: "uncertain", txHash: unresolved.txHash, explorer: unresolved.txHash ? `https://ccdexplorer.io/testnet/transaction/${unresolved.txHash}` : null, detail: `unresolved attempt ${unresolved.id}; no new transaction will be signed` };
    }

    const selected = selectNextProduct(products, state, remaining);
    const base = { mode: "EXECUTE" as const, selected: { id: selected.id, category: selected.category, name: selected.name, asset: selected.asset, priceAtomic: selected.priceAtomic }, remainingBeforeAtomic: remaining.toString(), txHash: null, explorer: null };

    const attempt: BotAttempt = { id: randomUUID(), at: now.toISOString(), productId: selected.id, category: selected.category, amountAtomic: selected.priceAtomic, status: "pending", txHash: null };
    state.attempts.push(attempt);
    saveBotState(cfg.statePath, state);

    let response: any;
    try {
      response = await store.buy(selected.id, { payTo: cfg.payTo, exactAmountAtomic: selected.priceAtomic });
    } catch (error) {
      attempt.status = "uncertain";
      attempt.detail = (error as Error).message;
      saveBotState(cfg.statePath, state);
      throw error;
    }

    const txHash = typeof response?.txHash === "string" && TX_HASH.test(response.txHash) ? response.txHash : null;
    const signed = !!response?.signed;
    const paid = response?.status >= 200 && response?.status < 300 && !!txHash;
    const uncertain = !paid && (signed || !!txHash);
    const status = paid ? "paid" : uncertain ? "uncertain" : "refused";
    attempt.status = status;
    attempt.txHash = txHash;
    attempt.detail = paid ? undefined : String(response?.reason ?? response?.error ?? `HTTP ${response?.status ?? "unknown"}`);
    if (paid || uncertain) state.cursor = (state.cursor + 1) % products.length;
    saveBotState(cfg.statePath, state);

    return { ...base, status, txHash, explorer: txHash ? String(response?.explorer ?? `https://ccdexplorer.io/testnet/transaction/${txHash}`) : null, detail: attempt.detail };
  } finally {
    release();
  }
}
