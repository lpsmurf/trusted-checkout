import { createClient, type Client } from "@libsql/client";
import type { EligibilityGrant, SpendLogEntry } from "@trusted-checkout/shared";

/** A grant plus what it was bound to when issued: the badge owner account and the eligibility policy digest. */
export type StoredGrant = EligibilityGrant & { ownerAccount?: string | null; policyDigest?: string | null };

/** Unpaid reservations stop counting towards the daily cap after this long (settlement never came). */
export const RESERVATION_TTL_MS = 15 * 60_000;
const DAY_MS = 24 * 3600_000;
const UNIQUE_PAYMENT_INDEX = "orders_payer_nonce_unique";

/** Reserved (recent, awaiting settlement) plus settled order amounts for one badge in the last 24 h. */
const COMMITTED_SQL = `SELECT COALESCE(SUM(CAST(amount AS INTEGER)), 0) FROM orders
  WHERE badge = ? AND created_at > ? AND (status = 'fulfilled' OR (status = 'awaiting_settlement' AND created_at > ?))`;

/**
 * Store database. Holds NO identity attributes (constitution principle II):
 * grants keep only a presentation hash, the statement text and expiry.
 */
/**
 * Version of the checks a grant was issued under. 2 = proof bound to the badge's on-chain
 * owner and to active credentials. 3 = grant also records that owner account and the
 * eligibility policy digest. Grants from older versions (NULL) are never used.
 */
export const GRANT_VERIFICATION_VERSION = 3;

export class StoreDb {
  constructor(private db: Client) {}

  static open(url: string, authToken?: string | null): StoreDb {
    return new StoreDb(createClient({ url, authToken: authToken ?? undefined }));
  }

  async migrate(): Promise<void> {
    await this.db.batch(
      [
        `CREATE TABLE IF NOT EXISTS challenges (
           challenge TEXT PRIMARY KEY, badge TEXT NOT NULL, created_at INTEGER NOT NULL, used INTEGER NOT NULL DEFAULT 0)`,
        `CREATE TABLE IF NOT EXISTS eligibility_grants (
           id TEXT PRIMARY KEY, badge TEXT NOT NULL, statement TEXT NOT NULL, presentation_hash TEXT NOT NULL,
           challenge TEXT NOT NULL, created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL)`,
        `CREATE INDEX IF NOT EXISTS grants_badge ON eligibility_grants(badge, expires_at)`,
        `CREATE TABLE IF NOT EXISTS orders (
           id TEXT PRIMARY KEY, badge TEXT NOT NULL, product_id TEXT NOT NULL, amount TEXT NOT NULL, asset TEXT NOT NULL,
           status TEXT NOT NULL, payer TEXT, nonce TEXT, tx_hash TEXT UNIQUE, fulfilment_code TEXT, created_at INTEGER NOT NULL)`,
        `CREATE TABLE IF NOT EXISTS spend_log (
           id INTEGER PRIMARY KEY AUTOINCREMENT, badge TEXT NOT NULL, order_id TEXT, product_id TEXT, decision TEXT NOT NULL,
           reason TEXT, amount TEXT, asset TEXT, tx_hash TEXT, proof_hash TEXT, ts INTEGER NOT NULL)`,
        `CREATE INDEX IF NOT EXISTS spend_badge ON spend_log(badge, ts)`
      ],
      "write"
    );
    // Production tables predate these columns: add them idempotently.
    for (const col of ["agent_wallet TEXT", "verification_version INTEGER", "owner_account TEXT", "policy_digest TEXT"]) {
      try {
        await this.db.execute(`ALTER TABLE eligibility_grants ADD COLUMN ${col}`);
      } catch (e) {
        if (!/duplicate column/i.test((e as Error).message)) throw e;
      }
    }
    // One order per payment (payer, nonce). Existing duplicates must not take the store down.
    try {
      await this.db.execute(
        `CREATE UNIQUE INDEX IF NOT EXISTS ${UNIQUE_PAYMENT_INDEX} ON orders(payer, nonce) WHERE payer IS NOT NULL AND nonce IS NOT NULL`
      );
    } catch (e) {
      console.warn(`spend-log: could not create unique index ${UNIQUE_PAYMENT_INDEX} (existing duplicate payments?): ${(e as Error).name}`);
    }
  }

  // --- challenges -------------------------------------------------------
  async saveChallenge(challenge: string, badge: string): Promise<void> {
    await this.db.execute({ sql: "INSERT INTO challenges VALUES (?, ?, ?, 0)", args: [challenge, badge, Date.now()] });
  }

  /** Marks the challenge used; returns false if unknown, used, wrong badge or older than 10 minutes. */
  async consumeChallenge(challenge: string, badge: string): Promise<boolean> {
    const r = await this.db.execute({
      sql: "UPDATE challenges SET used = 1 WHERE challenge = ? AND badge = ? AND used = 0 AND created_at > ?",
      args: [challenge, badge, Date.now() - 10 * 60_000]
    });
    return r.rowsAffected === 1;
  }

  // --- grants -----------------------------------------------------------
  async saveGrant(g: StoredGrant): Promise<void> {
    await this.db.execute({
      sql: "INSERT INTO eligibility_grants (id, badge, statement, presentation_hash, challenge, created_at, expires_at, agent_wallet, verification_version, owner_account, policy_digest) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
      args: [g.id, g.badge, g.statement, g.presentationHash, g.challenge, g.createdAt, g.expiresAt, g.agentWallet ?? null, GRANT_VERIFICATION_VERSION, g.ownerAccount ?? null, g.policyDigest ?? null]
    });
  }

  /** Latest grant issued under the current checks; grants from before owner/credential binding are ignored. */
  async latestGrant(badge: string): Promise<StoredGrant | null> {
    const r = await this.db.execute({
      sql: "SELECT * FROM eligibility_grants WHERE badge = ? AND verification_version >= ? ORDER BY expires_at DESC LIMIT 1",
      args: [badge, GRANT_VERIFICATION_VERSION]
    });
    const row = r.rows[0];
    if (!row) return null;
    return {
      id: String(row.id),
      badge: String(row.badge),
      statement: String(row.statement),
      presentationHash: String(row.presentation_hash),
      challenge: String(row.challenge),
      createdAt: Number(row.created_at),
      expiresAt: Number(row.expires_at),
      agentWallet: row.agent_wallet ? String(row.agent_wallet) : null,
      ownerAccount: row.owner_account ? String(row.owner_account) : null,
      policyDigest: row.policy_digest ? String(row.policy_digest) : null
    };
  }

  // --- orders -----------------------------------------------------------
  /**
   * Reserves an order atomically: one INSERT ... SELECT that only inserts while reserved plus
   * settled spend for the badge in the last 24 h, plus this amount, stays within `capAtomic`.
   * Single statement, so concurrent orders cannot all pass the cap. A second order for the same
   * (payer, nonce) hits the unique index and is reported as a duplicate.
   */
  async reserveOrder(
    o: { id: string; badge: string; productId: string; amount: string; asset: string; payer: string | null; nonce: string | null; fulfilmentCode: string },
    capAtomic: string
  ): Promise<"reserved" | "cap_exceeded" | "duplicate"> {
    const now = Date.now();
    try {
      const r = await this.db.execute({
        sql: `INSERT INTO orders (id, badge, product_id, amount, asset, status, payer, nonce, fulfilment_code, created_at)
              SELECT ?, ?, ?, ?, ?, 'awaiting_settlement', ?, ?, ?, ?
              WHERE (${COMMITTED_SQL}) + CAST(? AS INTEGER) <= CAST(? AS INTEGER)`,
        args: [o.id, o.badge, o.productId, o.amount, o.asset, o.payer, o.nonce, o.fulfilmentCode, now, o.badge, now - DAY_MS, now - RESERVATION_TTL_MS, o.amount, capAtomic]
      });
      return r.rowsAffected === 1 ? "reserved" : "cap_exceeded";
    } catch (e) {
      if (/UNIQUE constraint failed/i.test((e as Error).message)) return "duplicate";
      throw e;
    }
  }

  /** Called after settlement: links the on-chain tx to the one awaiting order for this payment, in one UPDATE. */
  async settleOrder(payer: string, nonce: string, txHash: string): Promise<{ id: string; badge: string; productId: string; amount: string; asset: string } | null> {
    const r = await this.db.execute({
      sql: `UPDATE orders SET status = 'fulfilled', tx_hash = ?
            WHERE id = (SELECT id FROM orders WHERE payer = ? AND nonce = ? AND status = 'awaiting_settlement' ORDER BY created_at DESC LIMIT 1)
              AND status = 'awaiting_settlement'
            RETURNING id, badge, product_id, amount, asset`,
      args: [txHash, payer, nonce]
    });
    const row = r.rows[0];
    if (!row) return null;
    return { id: String(row.id), badge: String(row.badge), productId: String(row.product_id), amount: String(row.amount), asset: String(row.asset) };
  }

  /** Marks the one awaiting order for this payment as failed. Returns its id, if any. */
  async failOrder(payer: string, nonce: string): Promise<string | null> {
    const r = await this.db.execute({
      sql: `UPDATE orders SET status = 'payment_failed'
            WHERE id = (SELECT id FROM orders WHERE payer = ? AND nonce = ? AND status = 'awaiting_settlement' ORDER BY created_at DESC LIMIT 1)
              AND status = 'awaiting_settlement'
            RETURNING id`,
      args: [payer, nonce]
    });
    return r.rows[0] ? String(r.rows[0].id) : null;
  }

  async txHashUsed(txHash: string): Promise<boolean> {
    const r = await this.db.execute({ sql: "SELECT 1 FROM orders WHERE tx_hash = ?", args: [txHash] });
    return r.rows.length > 0;
  }

  // --- spend log --------------------------------------------------------
  async append(e: SpendLogEntry): Promise<void> {
    await this.db.execute({
      sql: "INSERT INTO spend_log (badge, order_id, product_id, decision, reason, amount, asset, tx_hash, proof_hash, ts) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
      args: [e.badge, e.orderId, e.productId, e.decision, e.reason, e.amount, e.asset, e.txHash, e.proofHash, e.ts]
    });
  }

  async spendFor(badge: string, limit = 100): Promise<SpendLogEntry[]> {
    const r = await this.db.execute({ sql: "SELECT * FROM spend_log WHERE badge = ? ORDER BY id DESC LIMIT ?", args: [badge, limit] });
    return r.rows.map((row) => ({
      id: Number(row.id),
      badge: String(row.badge),
      orderId: (row.order_id as string) ?? null,
      productId: (row.product_id as string) ?? null,
      decision: row.decision as SpendLogEntry["decision"],
      reason: (row.reason as SpendLogEntry["reason"]) ?? null,
      amount: (row.amount as string) ?? null,
      asset: (row.asset as string) ?? null,
      txHash: (row.tx_hash as string) ?? null,
      proofHash: (row.proof_hash as string) ?? null,
      ts: Number(row.ts)
    }));
  }

  /**
   * Spend committed in the last 24 h, in atomic units: settled orders plus orders still awaiting
   * settlement that were reserved in the last 15 minutes. Same sum as the reserveOrder cap check.
   */
  async spentLast24h(badge: string): Promise<bigint> {
    const now = Date.now();
    const r = await this.db.execute({ sql: COMMITTED_SQL, args: [badge, now - DAY_MS, now - RESERVATION_TTL_MS] });
    return BigInt(String(r.rows[0]?.[0] ?? 0));
  }

  /** Test helper: raw order rows. */
  async ordersFor(payer: string, nonce: string): Promise<{ id: string; status: string; txHash: string | null }[]> {
    const r = await this.db.execute({ sql: "SELECT id, status, tx_hash FROM orders WHERE payer = ? AND nonce = ?", args: [payer, nonce] });
    return r.rows.map((row) => ({ id: String(row.id), status: String(row.status), txHash: row.tx_hash == null ? null : String(row.tx_hash) }));
  }

  /** Test helper: dump every stored value so tests can assert no identity attributes are present. */
  async dumpAll(): Promise<string> {
    const out: unknown[] = [];
    for (const t of ["challenges", "eligibility_grants", "orders", "spend_log"]) {
      out.push((await this.db.execute(`SELECT * FROM ${t}`)).rows);
    }
    return JSON.stringify(out);
  }
}
