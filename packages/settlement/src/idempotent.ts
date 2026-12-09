import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { challengeIntact, failure, type PaymentChallenge, type PaymentOutcome, type SettlementAdapter } from "./challenge.js";

export class ReplayError extends Error {
  constructor(readonly idempotencyKey: string, readonly storedChallengeHash: string, readonly presentedChallengeHash: string) {
    super(`idempotency key ${idempotencyKey} was already used for a different payment challenge`);
    this.name = "ReplayError";
  }
}

/**
 * What the ledger knows about the money behind an entry:
 * - "confirmed": paid and read back from the chain;
 * - "failed_on_chain": a tx was broadcast but the chain says it failed, so nothing moved;
 * - "uncertain": a tx hash exists but was not confirmed (timeout, HTTP error, mismatch); money may have moved;
 * - "none": nothing was broadcast.
 */
export type SettlementState = "confirmed" | "failed_on_chain" | "uncertain" | "none";

interface LedgerEntry { challengeHash: string; result: PaymentOutcome; recordedAt?: string; settlement?: SettlementState }

export function settlementState(r: PaymentOutcome): SettlementState {
  if (r.ok) return "confirmed";
  if (!r.txHash) return "none";
  if (typeof r.error === "string" && r.error.startsWith("TX_FAILED_ON_CHAIN")) return "failed_on_chain";
  return "uncertain";
}

/**
 * Wraps a SettlementAdapter so one idempotency key pays at most once:
 * - same key + same challenge hash: returns the stored result, adapter not called;
 * - same key + different challenge hash: throws ReplayError;
 * - quote expired (now > quoteExpiresAt): ok:false "QUOTE_EXPIRED", adapter not called;
 * - challenge fields edited after hashing: ok:false "CHALLENGE_TAMPERED", adapter not called.
 * A result is stored when it succeeded, or when it carries a tx hash (money may have moved).
 * A tx hash already recorded under another key is refused (TX_HASH_REUSED): one transaction
 * cannot pay for two purchases.
 * Concurrent calls with the same key share one in-flight payment.
 */
export class IdempotentSettlement implements SettlementAdapter {
  private ledger = new Map<string, LedgerEntry>();
  private inflight = new Map<string, { challengeHash: string; p: Promise<PaymentOutcome> }>();

  constructor(private inner: SettlementAdapter, private ledgerPath?: string) {
    if (ledgerPath && existsSync(ledgerPath)) {
      const raw = JSON.parse(readFileSync(ledgerPath, "utf8")) as Record<string, LedgerEntry>;
      for (const [k, v] of Object.entries(raw)) this.ledger.set(k, v);
    }
  }

  get mode() { return this.inner.mode; }

  async pay(ch: PaymentChallenge, now: Date): Promise<PaymentOutcome> {
    const key = ch.idempotencyKey;
    const prior = this.ledger.get(key) ?? this.inflight.get(key);
    if (prior) {
      if (prior.challengeHash !== ch.challengeHash) throw new ReplayError(key, prior.challengeHash, ch.challengeHash);
      return "result" in prior ? structuredClone(prior.result) : prior.p.then((r) => structuredClone(r));
    }
    if (!challengeIntact(ch)) return failure(ch, this.inner.mode, "CHALLENGE_TAMPERED");
    const expires = Date.parse(ch.quoteExpiresAt);
    if (Number.isNaN(expires) || now.getTime() > expires) return failure(ch, this.inner.mode, "QUOTE_EXPIRED");

    const p = this.inner.pay(ch, now);
    this.inflight.set(key, { challengeHash: ch.challengeHash, p });
    try {
      let result = await p;
      const reusedBy = result.txHash ? this.keyForTx(result.txHash, key) : null;
      if (reusedBy) {
        // Keep the hash so the (possibly moved) money stays reserved in the budget, but never call it paid.
        result = { ...result, ok: false, verifiedOnChain: false, error: `TX_HASH_REUSED: ${result.txHash} already recorded for ${reusedBy}` };
      }
      if (result.ok || result.txHash) {
        this.ledger.set(key, { challengeHash: ch.challengeHash, result: structuredClone(result), recordedAt: now.toISOString(), settlement: settlementState(result) });
        this.persist();
      }
      return result;
    } finally {
      this.inflight.delete(key);
    }
  }

  /** Another idempotency key already holding this tx hash, if any. */
  private keyForTx(txHash: string, ownKey: string): string | null {
    const h = txHash.toLowerCase();
    for (const [k, e] of this.ledger) if (k !== ownKey && e.result?.txHash?.toLowerCase() === h) return k;
    return null;
  }

  /** Stored result for a key, if any. */
  lookup(idempotencyKey: string): PaymentOutcome | null {
    const e = this.ledger.get(idempotencyKey);
    return e ? structuredClone(e.result) : null;
  }

  private persist() {
    if (!this.ledgerPath) return;
    mkdirSync(dirname(this.ledgerPath), { recursive: true });
    const tmp = `${this.ledgerPath}.tmp`;
    writeFileSync(tmp, JSON.stringify(Object.fromEntries(this.ledger), null, 2));
    renameSync(tmp, this.ledgerPath);
  }
}

/** When a ledger entry was recorded: its stamp, or for older entries the time in a "pur-<scenario>-YYYYMMDDHHMMSS" key. */
function entryTime(key: string, e: LedgerEntry): number {
  if (e.recordedAt) return Date.parse(e.recordedAt);
  const m = /-(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})$/.exec(key);
  return m ? Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]) : Number.NaN;
}

function readLedger(ledgerPath: string): Record<string, LedgerEntry> {
  return existsSync(ledgerPath) ? (JSON.parse(readFileSync(ledgerPath, "utf8")) as Record<string, LedgerEntry>) : {};
}

/**
 * What the persisted ledger says was already spent or may have been: in `mode` and `asset`,
 * recorded at or after `since`, every successful payment plus every entry with a tx hash that the
 * chain did not confirm as failed (uncertain money stays reserved). Entries with nothing broadcast
 * do not count. An entry with no readable time counts (fail closed). Feeds the mandate's
 * spentSoFar so the total budget holds across runs, not just within one.
 */
export function ledgerSpent(ledgerPath: string, o: { mode: PaymentOutcome["mode"]; asset: string; since: Date }): number {
  let total = 0;
  for (const [key, e] of Object.entries(readLedger(ledgerPath))) {
    const r = e.result;
    if (!r || r.mode !== o.mode || r.amount?.asset?.toLowerCase() !== o.asset.toLowerCase()) continue;
    const state = e.settlement ?? settlementState(r);
    if (state === "none" || state === "failed_on_chain") continue;
    const t = entryTime(key, e);
    if (!Number.isNaN(t) && t < o.since.getTime()) continue;
    total += Number(r.amount.amount);
  }
  return total;
}

/** Idempotency keys already used, so a replayed purchase is refused before routing. */
export function ledgerKeys(ledgerPath: string): Set<string> {
  return new Set(Object.keys(readLedger(ledgerPath)));
}
