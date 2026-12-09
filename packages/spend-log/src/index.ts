import { createClient, type Client } from "@libsql/client";
import type { EligibilityGrant, SpendLogEntry } from "@trusted-checkout/shared";

/**
 * Store database. Holds NO identity attributes (constitution principle II):
 * grants keep only a presentation hash, the statement text and expiry.
 */
/**
 * Version of the checks a grant was issued under. 2 = proof bound to the badge's on-chain
 * owner and to active credentials. Grants from older versions (NULL) are never used.
 */
export const GRANT_VERIFICATION_VERSION = 2;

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
    for (const col of ["agent_wallet TEXT", "verification_version INTEGER"]) {
      try {
        await this.db.execute(`ALTER TABLE eligibility_grants ADD COLUMN ${col}`);
      } catch (e) {
        if (!/duplicate column/i.test((e as Error).message)) throw e;
      }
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
  async saveGrant(g: EligibilityGrant): Promise<void> {
    await this.db.execute({
      sql: "INSERT INTO eligibility_grants (id, badge, statement, presentation_hash, challenge, created_at, expires_at, agent_wallet, verification_version) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
      args: [g.id, g.badge, g.statement, g.presentationHash, g.challenge, g.createdAt, g.expiresAt, g.agentWallet ?? null, GRANT_VERIFICATION_VERSION]
    });
  }

  /** Latest grant issued under the current checks; grants from before owner/credential binding are ignored. */
  async latestGrant(badge: string): Promise<EligibilityGrant | null> {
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
      agentWallet: row.agent_wallet ? String(row.agent_wallet) : null
    };
  }

  // --- orders -----------------------------------------------------------
  async createOrder(o: { id: string; badge: string; productId: string; amount: string; asset: string; payer: string | null; nonce: string | null; fulfilmentCode: string }): Promise<void> {
    await this.db.execute({
      sql: "INSERT INTO orders (id, badge, product_id, amount, asset, status, payer, nonce, fulfilment_code, created_at) VALUES (?, ?, ?, ?, ?, 'awaiting_settlement', ?, ?, ?, ?)",
      args: [o.id, o.badge, o.productId, o.amount, o.asset, o.payer, o.nonce, o.fulfilmentCode, Date.now()]
    });
  }

  /** Called after settlement: links the on-chain tx to the order. Returns the order id, if found. */
  async settleOrder(payer: string, nonce: string, txHash: string): Promise<{ id: string; badge: string; productId: string; amount: string; asset: string } | null> {
    const r = await this.db.execute({
      sql: "SELECT * FROM orders WHERE payer = ? AND nonce = ? AND status = 'awaiting_settlement' ORDER BY created_at DESC LIMIT 1",
      args: [payer, nonce]
    });
    const row = r.rows[0];
    if (!row) return null;
    await this.db.execute({ sql: "UPDATE orders SET status = 'fulfilled', tx_hash = ? WHERE id = ?", args: [txHash, row.id] });
    return { id: String(row.id), badge: String(row.badge), productId: String(row.product_id), amount: String(row.amount), asset: String(row.asset) };
  }

  async failOrder(payer: string, nonce: string): Promise<void> {
    await this.db.execute({ sql: "UPDATE orders SET status = 'payment_failed' WHERE payer = ? AND nonce = ? AND status = 'awaiting_settlement'", args: [payer, nonce] });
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

  /** Sum of settled spend in the last 24 h, in atomic units. */
  async spentLast24h(badge: string): Promise<bigint> {
    const r = await this.db.execute({
      sql: "SELECT amount FROM spend_log WHERE badge = ? AND decision = 'allowed' AND tx_hash IS NOT NULL AND ts > ?",
      args: [badge, Date.now() - 24 * 3600_000]
    });
    return r.rows.reduce((acc, row) => acc + BigInt(String(row.amount ?? "0")), 0n);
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
