import express, { type Express, type Request, type Response, type NextFunction, type RequestHandler } from "express";
import cors from "cors";
import { AccountAddress } from "@concordium/web-sdk";
import { randomUUID, randomBytes, createHash } from "node:crypto";
import { CATALOG, findProduct, toAtomic, Refusal, type ReasonCode, type StoreConfig } from "@trusted-checkout/shared";
import { normaliseBadge, isPlausibleBadge, type BadgeChecker } from "@trusted-checkout/registry";
import { buildStatement, newChallenge, statementLabel, type PresentationVerifier, type EligibilityPolicy } from "@trusted-checkout/identity";
import { decodePaymentHeader, payerAndNonce, type SettlementEvent } from "@trusted-checkout/payments";
import type { StoreDb } from "@trusted-checkout/spend-log";

export interface AppDeps {
  /** Exact bytes of agent-card/agent-card.json, if present. */
  agentCard?: string;
  /** Static buyer page (prove eligibility, spend log). */
  publicDir?: string;
  /** "testnet" (real rails) or "mock" (simulated registry, proofs and payments). */
  mode?: "testnet" | "mock";
  cfg: StoreConfig;
  db: StoreDb;
  badges: BadgeChecker;
  verifier: PresentationVerifier;
  /** x402 paywall factory; receives price lookup and settlement callback. */
  paywall: (priceFor: (productId: string) => string | null, onSettled: (e: SettlementEvent) => Promise<void>) => RequestHandler;
}

type Locals = { badge: string; proofHash: string | null; ownerAccount: string | null; agentWallet: string | null };

/** SHA-256 of the eligibility policy a grant was proved against; a policy change invalidates older grants. */
export function policyDigest(p: EligibilityPolicy): string {
  const canonical = JSON.stringify({
    minimumAge: p.minimumAge,
    sanctions: [...p.sanctionedNationalities].sort(),
    identityProviders: [...p.identityProviders].sort((a, b) => a - b),
    statement: statementLabel(p)
  });
  return createHash("sha256").update(canonical).digest("hex");
}

/** Only these error fields are ever logged: never the raw error (body-parser attaches the request body). */
function safeErrorLog(err: unknown, status: number): Record<string, unknown> {
  const e = (err ?? {}) as { name?: unknown; type?: unknown; message?: unknown; stack?: unknown };
  const out: Record<string, unknown> = { name: typeof e.name === "string" ? e.name : typeof err, status };
  if (typeof e.type === "string") out.type = e.type;
  // Client-error messages and stacks can quote the request body (e.g. JSON parse errors): 5xx only.
  if (status >= 500) {
    if (typeof e.message === "string") out.message = e.message;
    if (typeof e.stack === "string") out.stack = e.stack;
  }
  return out;
}

export function createApp({ cfg, db, badges, verifier, paywall, agentCard, publicDir, mode = "testnet" }: AppDeps): Express {
  const app = express();
  app.use(cors({ exposedHeaders: ["PAYMENT-REQUIRED", "PAYMENT-RESPONSE", "X-PAYMENT-RESPONSE"] }));
  app.use(express.json({ limit: "512kb" }));

  const policy: EligibilityPolicy = {
    minimumAge: 18,
    sanctionedNationalities: cfg.sanctions,
    identityProviders: cfg.identityProviders
  };
  const currentPolicyDigest = policyDigest(policy);
  const capAtomic = () => toAtomic(String(cfg.spendCapDaily), cfg.assetDecimals);
  const priceFor = (id: string) => {
    const p = findProduct(id);
    return p ? toAtomic(p.price, cfg.assetDecimals) : null;
  };

  const refuse = async (res: Response, badge: string, reason: ReasonCode, status = 403, extra: Record<string, unknown> = {}) => {
    const pid = res.locals.productId as string | undefined;
    // Only log catalogue product ids: request paths are attacker-controlled.
    await db.append({ badge: badge || "(none)", orderId: null, productId: pid && findProduct(pid) ? pid : null, decision: "refused", reason, amount: null, asset: null, txHash: null, proofHash: null, ts: Date.now() });
    res.status(status).json({ error: "forbidden", reason, ...extra });
  };

  // --- gates (constitution principle III: gate before price) -------------
  const badgeGate: RequestHandler = async (req, res, next) => {
    const raw = req.header("x-agent-badge")?.trim();
    res.locals.productId = req.params.productId;
    if (!raw) return refuse(res, "", "badge_missing");
    // Malformed badges never reach the spend log or the registry.
    const badge = normaliseBadge(raw);
    if (!isPlausibleBadge(badge)) { res.status(400).json({ error: "bad_request", reason: "badge_invalid" }); return; }
    try {
      const ref = await badges.check(badge);
      if (!ref.valid) {
        const reason: ReasonCode = !ref.status ? "badge_invalid" : ref.status !== "Active" ? "agent_inactive" : !ref.cardHashMatches ? "card_hash_mismatch" : ref.issues.some((i) => i.includes("trusted")) ? "untrusted_registry" : "badge_invalid";
        return refuse(res, ref.badge, reason, 403, { issues: ref.issues });
      }
      (res.locals as Locals).badge = ref.badge;
      (res.locals as Locals).ownerAccount = ref.ownerAccount;
      next();
    } catch (e) {
      return refuse(res, badge, "badge_invalid", 403, { issues: [(e as Error).message] });
    }
  };

  const eligibilityGate: RequestHandler = async (_req, res, next) => {
    const { badge } = res.locals as Locals;
    const g = await db.latestGrant(badge);
    if (!g) return refuse(res, badge, "eligibility_missing");
    if (g.expiresAt < Date.now()) return refuse(res, badge, "eligibility_expired");
    // Grant must still match the badge's current on-chain owner and the current eligibility policy.
    const { ownerAccount } = res.locals as Locals;
    if (!g.ownerAccount || g.ownerAccount !== ownerAccount || g.policyDigest !== currentPolicyDigest) return refuse(res, badge, "grant_stale");
    (res.locals as Locals).proofHash = g.presentationHash;
    (res.locals as Locals).agentWallet = g.agentWallet ?? null;
    next();
  };

  const productAndCapGate: RequestHandler = async (req, res, next) => {
    const { badge } = res.locals as Locals;
    const p = findProduct(String(req.params.productId));
    if (!p) return refuse(res, badge, "unknown_product", 404);
    if (p.stock <= 0) return refuse(res, badge, "out_of_stock", 409);
    // Cheap pre-check (reserved + settled) so over-cap agents never see a price; the atomic check is reserveOrder.
    const spent = await db.spentLast24h(badge);
    if (spent + BigInt(priceFor(p.id)!) > BigInt(capAtomic())) return refuse(res, badge, "spend_cap_exceeded", 403, { capDaily: cfg.spendCapDaily });
    next();
  };

  const onSettled = async (e: SettlementEvent) => {
    // Runs inside the x402 hook after a (possibly real) settlement: never throw, log ids only.
    try {
      if (!e.success) {
        await db.failOrder(e.payer, e.nonce);
        return;
      }
      const order = await db.settleOrder(e.payer, e.nonce, e.txHash);
      if (!order) return;
      const grant = await db.latestGrant(order.badge);
      await db.append({ badge: order.badge, orderId: order.id, productId: order.productId, decision: "allowed", reason: null, amount: order.amount, asset: order.asset, txHash: e.txHash, proofHash: grant?.presentationHash ?? null, ts: Date.now() });
    } catch (err) {
      console.error("settlement bookkeeping failed", { txHash: e.txHash || null, nonce: e.nonce, success: e.success, error: (err as Error)?.name ?? "unknown" });
    }
  };

  // --- routes -------------------------------------------------------------
  app.get("/healthz", (_req, res) => { res.json({ ok: true, mode, network: mode === "mock" ? "mock" : cfg.network, asset: cfg.asset }); });
  if (publicDir) app.use(express.static(publicDir));

  /** Agent Card for the registered shopper, served byte-for-byte so its SHA-256 matches the on-chain hash. */
  app.get(["/agent-card.json", "/.well-known/agent-card.json"], (_req, res) => {
    if (!agentCard) { res.status(404).json({ error: "no_card" }); return; }
    res.type("application/json").send(agentCard);
  });

  app.get("/catalog", (_req, res) => {
    res.json(CATALOG.map((p) => ({ ...p, asset: cfg.asset, network: cfg.network, priceAtomic: toAtomic(p.price, cfg.assetDecimals) })));
  });

  /** Proof request for the owner's wallet, bound to one agent badge. */
  app.get("/grants/challenge", async (req, res) => {
    const badge = normaliseBadge(req.header("x-agent-badge")?.trim() ?? String(req.query.badge ?? ""));
    if (!badge) { res.status(400).json({ error: "bad_request", reason: "badge_missing" }); return; }
    if (!isPlausibleBadge(badge)) { res.status(400).json({ error: "bad_request", reason: "badge_invalid" }); return; }
    const challenge = newChallenge();
    await db.saveChallenge(challenge, badge);
    res.json({ challenge, statement: buildStatement(policy), label: statementLabel(policy), ttlHours: cfg.grantTtlHours });
  });

  /** Owner submits the verifiable presentation; store keeps only its hash. */
  app.post("/grants", async (req, res) => {
    const badge = normaliseBadge(req.header("x-agent-badge")?.trim() ?? String(req.body?.badge ?? ""));
    const { challenge, presentation } = req.body ?? {};
    if (!badge || !challenge || !presentation) { res.status(400).json({ error: "bad_request" }); return; }
    if (!isPlausibleBadge(badge)) { res.status(400).json({ error: "bad_request", reason: "badge_invalid" }); return; }
    let agentWallet: string | null = null;
    if (req.body?.agentWallet != null && req.body.agentWallet !== "") {
      try { agentWallet = AccountAddress.fromBase58(String(req.body.agentWallet)).address; }
      catch { res.status(400).json({ error: "bad_request", detail: "agentWallet is not a valid account address" }); return; }
    }
    if (!(await db.consumeChallenge(String(challenge), badge))) return refuse(res, badge, "challenge_unknown");
    const json = typeof presentation === "string" ? presentation : JSON.stringify(presentation);
    const v = await verifier.verify(json, String(challenge), policy);
    if (!v.ok) return refuse(res, badge, "proof_invalid", 403, { detail: v.reason });
    // The proof must come from the badge's on-chain owner account, not just any identity.
    const ref = await badges.check(badge).catch(() => null);
    const owner = ref?.valid ? ref.ownerAccount : null;
    if (!owner || !v.accounts?.length || !v.accounts.every((a) => a === owner)) return refuse(res, badge, "owner_mismatch");
    const now = Date.now();
    const grant = { id: randomUUID(), badge, statement: statementLabel(policy), presentationHash: v.presentationHash, challenge: String(challenge), createdAt: now, expiresAt: now + cfg.grantTtlHours * 3600_000, agentWallet, ownerAccount: owner, policyDigest: currentPolicyDigest };
    await db.saveGrant(grant);
    res.status(201).json({ id: grant.id, badge, agentWallet, statement: grant.statement, expiresAt: new Date(grant.expiresAt).toISOString() });
  });

  app.get("/grants/:badge", async (req, res) => {
    const b = normaliseBadge(String(req.params.badge));
    const g = isPlausibleBadge(b) ? await db.latestGrant(b) : null;
    if (!g) { res.json({ badge: b, valid: false }); return; }
    // Same binding as eligibilityGate: unexpired, current owner, current policy.
    const ref = await badges.check(b).catch(() => null);
    const owner = ref?.valid ? ref.ownerAccount : null;
    const valid = g.expiresAt > Date.now() && !!g.ownerAccount && g.ownerAccount === owner && g.policyDigest === currentPolicyDigest;
    res.json({ badge: g.badge, agentWallet: g.agentWallet ?? null, statement: g.statement, expiresAt: new Date(g.expiresAt).toISOString(), valid });
  });

  app.post(
    "/orders/:productId",
    badgeGate,
    eligibilityGate,
    productAndCapGate,
    paywall(priceFor, onSettled),
    async (req: Request, res: Response) => {
      // Reached only with a verified x402 payment; settlement runs after this response is produced.
      const { badge } = res.locals as Locals;
      const p = findProduct(String(req.params.productId))!;
      const payment = decodePaymentHeader(req.header("payment-signature") ?? req.header("x-payment"));
      const { payer, nonce } = payerAndNonce(payment);
      // A non-2xx here makes the x402 middleware skip settlement, so nothing is charged.
      const { ownerAccount, agentWallet } = res.locals as Locals;
      const expectedPayer = agentWallet ?? ownerAccount;
      // Mock mode has no real accounts, so payer binding applies to testnet only.
      if (mode !== "mock" && (!payer || !expectedPayer || payer !== expectedPayer)) return refuse(res, badge, "payer_mismatch");
      const orderId = randomUUID();
      const code = `TESTNET-${p.category.toUpperCase()}-${randomBytes(4).toString("hex").toUpperCase()}`;
      // Atomic reservation against the daily cap; refusing here (non-2xx) means nothing settles.
      const reserved = await db.reserveOrder({ id: orderId, badge, productId: p.id, amount: priceFor(p.id)!, asset: cfg.asset, payer: payer || null, nonce: nonce || null, fulfilmentCode: code }, capAtomic());
      if (reserved === "duplicate") return refuse(res, badge, "duplicate_payment", 409);
      if (reserved === "cap_exceeded") return refuse(res, badge, "spend_cap_exceeded", 403, { capDaily: cfg.spendCapDaily });
      res.json({ orderId, productId: p.id, name: p.name, fulfilmentCode: code, note: "Testnet mock code. Not redeemable." });
    }
  );

  app.get("/agents/:badge/spend", async (req, res) => {
    res.json(await db.spendFor(normaliseBadge(String(req.params.badge))));
  });

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof Refusal) { res.status(err.status).json({ error: "forbidden", reason: err.reason }); return; }
    const e = (err ?? {}) as { status?: unknown; statusCode?: unknown };
    const raw = Number(e.status ?? e.statusCode);
    const status = Number.isInteger(raw) && raw >= 400 && raw < 600 ? raw : 500;
    console.error("request failed", safeErrorLog(err, status));
    if (status === 413) { res.status(413).json({ error: "payload_too_large" }); return; }
    if (status < 500) { res.status(status).json({ error: "bad_request" }); return; }
    res.status(500).json({ error: "internal" });
  });

  return app;
}
