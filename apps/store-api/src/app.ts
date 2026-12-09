import express, { type Express, type Request, type Response, type NextFunction, type RequestHandler } from "express";
import cors from "cors";
import { AccountAddress } from "@concordium/web-sdk";
import { randomUUID, randomBytes } from "node:crypto";
import { CATALOG, findProduct, toAtomic, Refusal, type ReasonCode, type StoreConfig } from "@trusted-checkout/shared";
import { normaliseBadge, type BadgeChecker } from "@trusted-checkout/registry";
import { buildStatement, newChallenge, statementLabel, type PresentationVerifier, type EligibilityPolicy } from "@trusted-checkout/identity";
import { createPayrollPayoutPlan, PayrollValidationError } from "@trusted-checkout/payroll";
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

export function createApp({ cfg, db, badges, verifier, paywall, agentCard, publicDir, mode = "testnet" }: AppDeps): Express {
  const app = express();
  app.use(cors({ exposedHeaders: ["PAYMENT-REQUIRED", "PAYMENT-RESPONSE", "X-PAYMENT-RESPONSE"] }));
  app.use(express.json({ limit: "512kb" }));

  const policy: EligibilityPolicy = {
    minimumAge: 18,
    sanctionedNationalities: cfg.sanctions,
    identityProviders: cfg.identityProviders
  };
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
    const badge = req.header("x-agent-badge")?.trim();
    res.locals.productId = req.params.productId;
    if (!badge) return refuse(res, "", "badge_missing");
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
    (res.locals as Locals).proofHash = g.presentationHash;
    (res.locals as Locals).agentWallet = g.agentWallet ?? null;
    next();
  };

  const productAndCapGate: RequestHandler = async (req, res, next) => {
    const { badge } = res.locals as Locals;
    const p = findProduct(String(req.params.productId));
    if (!p) return refuse(res, badge, "unknown_product", 404);
    if (p.stock <= 0) return refuse(res, badge, "out_of_stock", 409);
    const spent = await db.spentLast24h(badge);
    const cap = BigInt(toAtomic(String(cfg.spendCapDaily), cfg.assetDecimals));
    if (spent + BigInt(priceFor(p.id)!) > cap) return refuse(res, badge, "spend_cap_exceeded", 403, { capDaily: cfg.spendCapDaily });
    next();
  };

  const onSettled = async (e: SettlementEvent) => {
    if (!e.success) {
      await db.failOrder(e.payer, e.nonce);
      return;
    }
    const order = await db.settleOrder(e.payer, e.nonce, e.txHash);
    if (!order) return;
    const grant = await db.latestGrant(order.badge);
    await db.append({ badge: order.badge, orderId: order.id, productId: order.productId, decision: "allowed", reason: null, amount: order.amount, asset: order.asset, txHash: e.txHash, proofHash: grant?.presentationHash ?? null, ts: Date.now() });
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

  /**
   * Builds a deterministic payroll preview only. This route does not persist the
   * request, broadcast a transaction, invoke x402, or move funds.
   */
  app.post("/payroll/preview", async (req, res, next) => {
    try {
      const { employer, recipients, policy: payrollPolicy } = req.body ?? {};
      const employerAgentRef = typeof employer?.agentRef === "string" ? employer.agentRef.trim() : "";
      // Registration is resolved server-side; callers cannot self-assert it in the request body.
      const registration = employerAgentRef ? await badges.check(employerAgentRef).catch(() => null) : null;
      const plan = createPayrollPayoutPlan(
        { agentRef: employerAgentRef, registered: registration?.valid === true },
        recipients,
        payrollPolicy
      );
      res.json({ previewOnly: true, plan });
    } catch (error) {
      if (error instanceof PayrollValidationError) {
        res.status(400).json({
          previewOnly: true,
          error: "payroll_validation_failed",
          code: error.code,
          ...(error.employeeRef ? { employeeRef: error.employeeRef } : {})
        });
        return;
      }
      next(error);
    }
  });

  /** Proof request for the owner's wallet, bound to one agent badge. */
  app.get("/grants/challenge", async (req, res) => {
    const badge = normaliseBadge(req.header("x-agent-badge")?.trim() ?? String(req.query.badge ?? ""));
    if (!badge) { res.status(400).json({ error: "bad_request", reason: "badge_missing" }); return; }
    const challenge = newChallenge();
    await db.saveChallenge(challenge, badge);
    res.json({ challenge, statement: buildStatement(policy), label: statementLabel(policy), ttlHours: cfg.grantTtlHours });
  });

  /** Owner submits the verifiable presentation; store keeps only its hash. */
  app.post("/grants", async (req, res) => {
    const badge = normaliseBadge(req.header("x-agent-badge")?.trim() ?? String(req.body?.badge ?? ""));
    const { challenge, presentation } = req.body ?? {};
    if (!badge || !challenge || !presentation) { res.status(400).json({ error: "bad_request" }); return; }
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
    const grant = { id: randomUUID(), badge, statement: statementLabel(policy), presentationHash: v.presentationHash, challenge: String(challenge), createdAt: now, expiresAt: now + cfg.grantTtlHours * 3600_000, agentWallet };
    await db.saveGrant(grant);
    res.status(201).json({ id: grant.id, badge, agentWallet, statement: grant.statement, expiresAt: new Date(grant.expiresAt).toISOString() });
  });

  app.get("/grants/:badge", async (req, res) => {
    const b = normaliseBadge(String(req.params.badge));
    const g = await db.latestGrant(b);
    res.json(g ? { badge: g.badge, agentWallet: g.agentWallet ?? null, statement: g.statement, expiresAt: new Date(g.expiresAt).toISOString(), valid: g.expiresAt > Date.now() } : { badge: b, valid: false });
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
      await db.createOrder({ id: orderId, badge, productId: p.id, amount: priceFor(p.id)!, asset: cfg.asset, payer, nonce, fulfilmentCode: code });
      res.json({ orderId, productId: p.id, name: p.name, fulfilmentCode: code, note: "Testnet mock code. Not redeemable." });
    }
  );

  app.get("/agents/:badge/spend", async (req, res) => {
    res.json(await db.spendFor(normaliseBadge(String(req.params.badge))));
  });

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof Refusal) { res.status(err.status).json({ error: "forbidden", reason: err.reason }); return; }
    console.error(err);
    res.status(500).json({ error: "internal" });
  });

  return app;
}
