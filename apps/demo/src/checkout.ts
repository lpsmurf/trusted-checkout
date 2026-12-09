/**
 * The v2 checkout orchestrator: mandate → buyer check → trust router (verify, quote,
 * policy, re-confirm) → conditional settlement workflow → delivery → audit chain →
 * optional anchor → Accountability Passport → reputation.
 * Every external integration reports REAL or SIMULATED; nothing here claims a chain
 * effect that an adapter did not read back.
 */
import type {
  AccountabilityPassport, AgentCard, AnchorResult, AuditEvent, IntegrationMode, Mandate,
  PurchaseState, ReputationScore, RouteResult, SellerAgent, SellerVerification, SellerVerifier
} from "@trusted-checkout/shared";
import { hashCanonical } from "@trusted-checkout/shared";
import { mandateHash, remainingBudget, validateMandate } from "@trusted-checkout/mandates";
import { PolicyFirewall, POLICY_VERSION, formatMoney, humanApprovalRequired } from "@trusted-checkout/policy-engine";
import { route } from "@trusted-checkout/trust-router";
import { createChallenge, IdempotentSettlement, type PaymentOutcome, type SettlementAdapter, type AuditAnchor } from "@trusted-checkout/settlement";
import { PurchaseStateMachine, deliverProtected, SimulatedFulfilment, StoreReceiptFulfilment, type FulfilmentResult } from "@trusted-checkout/fulfillment";
import { AuditChain, buildPassport, verifyChain } from "@trusted-checkout/audit-passport";
import { computeReputation, outcomesFromEvents } from "@trusted-checkout/reputation";

/**
 * One integration's label. `verified` is false when a REAL integration was attempted but nothing was
 * read back from the chain (or it was not exercised): show it as REAL (unconfirmed), never plain REAL.
 */
export interface Integration { name: string; mode: IntegrationMode; evidence: string; link?: string; verified?: boolean }

/** Live check of the store's identity grant for the buyer badge (GET /grants/:badge). */
export interface PrincipalCheck { valid: boolean; expiresAt?: string | null; statement?: unknown; agentWallet?: string | null; source: string }

export interface BuyerContext {
  agentId: string;
  badge: string | null;
  card: AgentCard;
  verifier: SellerVerifier;
}

export interface CheckoutInput {
  scenario: string;
  purchaseId: string;
  mandate: Mandate;
  buyer: BuyerContext;
  sellers: SellerAgent[];
  sellerVerifier: SellerVerifier;
  settlement: SettlementAdapter;
  settlementWhy: string;
  anchor: AuditAnchor | null;
  anchorWhy: string;
  spentBefore: number;
  seenKeys?: ReadonlySet<string>;
  humanApproved?: boolean;
  audit: AuditChain;
  clock: () => Date;
  ledgerPath?: string;
  want: string;
  category: "esim" | "airtime";
  /** Result of reading the store's grant for this badge, when the run talks to the live store. */
  principalCheck?: PrincipalCheck | null;
}

export interface RunFile {
  runId: string;
  generatedAt: string;
  scenario: string;
  narrative: string[];
  buyer: { agentId: string; badge: string | null; card: AgentCard; cardHash: string; verification: SellerVerification };
  principal: Mandate["principalVerification"];
  mandate: Mandate;
  mandateHash: string;
  spentBefore: number;
  remainingAfter: number;
  route: RouteResult;
  purchase: { purchaseId: string; state: PurchaseState; approval: { required: boolean; approvedBy: string | null } };
  settlement: PaymentOutcome | null;
  delivery: { ok: boolean; mode: IntegrationMode; evidenceHash: string; reference: string } | null;
  passport: AccountabilityPassport;
  events: AuditEvent[];
  chain: { ok: boolean; head: string; count: number };
  anchor: AnchorResult | null;
  reputation: ReputationScore[];
  integrations: Integration[];
  /** delivered secret is NOT in the run file; only the fact that one was issued */
  secretIssued: boolean;
}

export async function runCheckout(i: CheckoutInput): Promise<{ run: RunFile; secret: string | null; log: string[] }> {
  const log: string[] = [];
  const say = (s: string) => log.push(s);
  const now = i.clock();
  const { audit } = i;

  // 1. Mandate
  const mv = validateMandate(i.mandate);
  if (!mv.ok) throw new Error("mandate invalid: " + mv.errors.join("; "));
  const mHash = mandateHash(i.mandate);
  const m = i.mandate;
  audit.append(i.purchaseId, "mandate.loaded", {
    mandateId: m.id, mandateHash: mHash, buyerAgentId: m.buyerAgentId, asset: m.asset,
    maxPerPurchase: m.maxPerPurchase, totalBudget: m.totalBudget, spentBefore: i.spentBefore,
    allowedCategories: m.allowedCategories, requireVerifiedSeller: m.requireVerifiedSeller,
    allowQuoteIncrease: m.allowQuoteIncrease, humanApprovalAbove: m.humanApprovalAbove, expiresAt: m.expiresAt
  });
  const fm = (n: number) => formatMoney(n, m.decimals, m.asset);
  say(`Mandate ${m.id} loaded: max ${fm(m.maxPerPurchase)} per purchase, budget ${fm(m.totalBudget)} (${fm(remainingBudget(m, i.spentBefore))} left), categories ${m.allowedCategories.join("+")}, verified sellers only, no quote increases, human approval above ${fm(m.humanApprovalAbove)}.`);

  // 2. Buyer agent
  const buyerVerification = await i.buyer.verifier.verify({ agentId: i.buyer.agentId, card: i.buyer.card, badge: i.buyer.badge });
  audit.append(i.purchaseId, buyerVerification.verified ? "buyer.verified" : "buyer.unverified", {
    buyerAgentId: i.buyer.agentId, badge: i.buyer.badge, mode: buyerVerification.mode, source: buyerVerification.source, issues: buyerVerification.issues
  });
  say(`Buyer agent ${i.buyer.badge ?? i.buyer.agentId}: ${buyerVerification.verified ? "verified" : "NOT verified"} [${buyerVerification.mode}] (${buyerVerification.source}).`);

  const sm = new PurchaseStateMachine(i.purchaseId, audit);
  audit.append(i.purchaseId, "state.requested", { category: i.category, idempotencyKey: i.purchaseId });

  // 3. Route
  const firewall = new PolicyFirewall({ audit });
  const routeResult = await route({
    mandate: m,
    request: { purchaseId: i.purchaseId, idempotencyKey: i.purchaseId, category: i.category, want: i.want },
    sellers: i.sellers, verifier: i.sellerVerifier, firewall, spentSoFar: i.spentBefore, now,
    seenKeys: i.seenKeys ?? new Set(), audit, humanApproved: i.humanApproved
  });
  say(`${routeResult.considered.length} seller(s) discovered.`);
  for (const p of routeResult.considered) {
    const q = p.originalQuote ? fm(p.originalQuote.price.amount) : "no quote";
    const f = p.finalQuote && p.originalQuote && p.finalQuote.price.amount !== p.originalQuote.price.amount ? ` → ${fm(p.finalQuote.price.amount)}` : "";
    say(`  ${p.rejected ? "✗" : "✓"} ${p.sellerName.padEnd(12)} ${p.verification.verified ? "verified" : "unverified"} [${p.verification.mode}]  ${q}${f}  ${p.rejected ? (p.rejectionReason ?? p.decision.code + ": " + p.decision.reason) : p.decision.code}`);
  }
  say(routeResult.selectionReason);

  let payment: PaymentOutcome | null = null;
  let delivery: FulfilmentResult | null = null;
  let approvalRequired = false;
  let approvedBy: string | null = null;
  const sel = routeResult.selected;

  if (!sel || !buyerVerification.verified) {
    sm.transition("blocked", { code: sel ? "BUYER_NOT_VERIFIED" : routeResult.considered[0]?.decision.code ?? "NO_PROVIDER", reason: sel ? "buyer agent not verified" : routeResult.selectionReason });
    say("Purchase blocked. No payment was attempted.");
  } else {
    // Required by amount vs threshold, independent of the final decision (which is ALLOWED once a human approved).
    approvalRequired = sel.decision.escalate || humanApprovalRequired(m, sel.finalQuote?.price.amount ?? 0);
    if (approvalRequired && !i.humanApproved) {
      sm.transition("blocked", { code: "HUMAN_APPROVAL_REQUIRED", reason: sel.decision.reason });
      say(`Blocked pending human approval: ${sel.decision.reason}`);
    } else {
      approvedBy = approvalRequired ? "human" : "policy";
      const q = sel.finalQuote!;
      sm.transition("approved", { sellerAgentId: sel.sellerAgentId, quoteId: q.quoteId, amount: q.price.amount, asset: q.price.asset, approvedBy, humanApproved: approvalRequired, policyVersion: POLICY_VERSION });
      say(`Policy approves ${sel.sellerName} at ${fm(q.price.amount)} (${sel.decision.code}).`);

      // 4. Settlement
      const ch = createChallenge(i.purchaseId, q, i.purchaseId);
      audit.append(i.purchaseId, "settlement.challenge", {
        challengeHash: ch.challengeHash, payTo: ch.payTo, amount: ch.amount, asset: ch.asset, productId: ch.productId, quoteExpiresAt: ch.quoteExpiresAt, mode: i.settlement.mode
      });
      sm.transition("payment_pending", { challengeHash: ch.challengeHash, mode: i.settlement.mode });
      const settle = new IdempotentSettlement(i.settlement, i.ledgerPath);
      payment = await settle.pay(ch, i.clock());
      if (payment.ok) {
        sm.transition("paid", { mode: payment.mode, txHash: payment.txHash, explorerUrl: payment.explorerUrl, verifiedOnChain: payment.verifiedOnChain, reference: (payment as any).reference ?? null, amount: q.price.amount, asset: q.price.asset });
        say(`Paid ${fm(q.price.amount)} to ${q.payTo} [${payment.mode}]${payment.txHash ? ` tx ${payment.txHash} (verified on chain: ${payment.verifiedOnChain ? "yes" : "no"})` : ` (${(payment as any).reference ?? "no tx"})`}.`);

        // 5. Delivery
        // After a REAL payment only the store's receipt counts; never fall back to a simulated code.
        const adapter = payment.mode === "REAL" ? new StoreReceiptFulfilment() : new SimulatedFulfilment();
        delivery = await deliverProtected(sm, adapter, { purchaseId: i.purchaseId, quote: q, paymentTxHash: payment.txHash, providerReceipt: payment.providerReceipt ?? null });
        say(delivery.ok ? `Delivered [${delivery.mode}], evidence ${delivery.evidenceHash.slice(0, 16)}…` : `Delivery failed [${delivery.mode}]: ${delivery.error}. Refund pending (manual); no automatic retry of a paid order.`);
      } else {
        sm.transition("payment_failed", { mode: payment.mode, error: payment.error ?? "unknown", detail: payment.detail ?? null });
        say(`Payment failed [${payment.mode}]: ${payment.error}${payment.detail ? ` (${payment.detail})` : ""}`);
      }
    }
  }

  // 6. Chain, anchor, passport
  const events = audit.forPurchase(i.purchaseId);
  const chainCheck = verifyChain(audit.events());
  if (!chainCheck.ok) throw new Error(`audit chain broken at ${chainCheck.index}: ${chainCheck.reason}`);
  let anchor: AnchorResult | null = null;
  if (i.anchor) {
    try {
      anchor = await i.anchor.anchor(chainCheck.head, i.purchaseId);
    } catch (e) {
      // Never lose the run record because the node is down: keep the passport, mark it unanchored.
      say(`Audit anchor FAILED (${e instanceof Error ? e.message.slice(0, 120) : String(e)}); passport written without an anchor.`);
      anchor = null;
    }
    if (anchor) say(`Audit head ${chainCheck.head.slice(0, 16)}… anchored [${anchor.mode}]${anchor.txHash ? ` tx ${anchor.txHash} (verified on chain: ${anchor.verifiedOnChain ? "yes" : "no"})` : ""}.`);
  }
  const passport = buildPassport({
    purchaseId: i.purchaseId, mandate: m, mandateHash: mHash, policyVersion: POLICY_VERSION, route: routeResult,
    payment: payment ? stripPayment(payment) : null, deliveryEvidenceHash: delivery?.evidenceHash ?? null,
    finalState: sm.state, events: audit.events(), anchor, generatedAt: i.clock().toISOString()
  });
  say(`Accountability Passport ${hashCanonical(passport).slice(0, 16)}… generated (${passport.eventCount} events, head ${passport.eventChainHead.slice(0, 16)}…).`);

  const outcomes = outcomesFromEvents(audit.events());
  const reputation = i.sellers.map((s) => computeReputation(s.agentId, outcomes));

  const spentNow = sm.history.includes("paid") && sel?.finalQuote ? sel.finalQuote.price.amount : 0;
  // REAL only if every seller in this run was checked against the live registry (a composite verifier
  // reports its primary's mode even when it fell back to the local fixture for badgeless sellers).
  const checks = routeResult.considered.map((p) => p.verification.mode);
  const sellerMode: Integration["mode"] = checks.length > 0 && checks.every((m) => m === "REAL") ? "REAL" : "SIMULATED";
  const integrations: Integration[] = [
    { name: "Agent Registry: buyer badge", mode: buyerVerification.mode, evidence: buyerVerification.source, ...(buyerVerification.mode === "REAL" ? { verified: buyerVerification.verified === true } : {}) },
    { name: "Seller verification", mode: sellerMode, evidence: sellerMode === "REAL" ? "hosted Agent Registry check-badge for every seller (a seller without a badge is refused)" : "local registry fixture (offline run)" },
    principalIntegration(m, payment, i.principalCheck ?? null),
    {
      name: "x402 settlement", mode: i.settlement.mode,
      evidence: payment ? (payment.ok || i.settlement.mode !== "REAL" ? i.settlementWhy : `attempted, not settled: ${payment.error ?? "unknown"}`) : `${i.settlementWhy}; no payment attempted`,
      ...(i.settlement.mode === "REAL" ? { verified: !!payment?.verifiedOnChain } : {}),
      ...(payment?.explorerUrl ? { link: payment.explorerUrl } : {})
    },
    { name: "Delivery", mode: delivery?.mode ?? "SIMULATED", evidence: delivery ? (delivery.mode === "REAL" ? "fulfilment receipt from the live store (testnet mock code, hash only here)" : "simulated eSIM code, hash only") : "no delivery" },
    { name: "Audit anchor", mode: anchor?.mode ?? "SIMULATED", evidence: anchor ? (anchor.mode === "REAL" ? `RegisterData TC1:<head> read back: ${anchor.verifiedOnChain ? "match" : "not verified"}` : i.anchorWhy) : i.anchorWhy, ...(anchor?.mode === "REAL" ? { verified: !!anchor.verifiedOnChain } : {}), ...(anchor?.explorerUrl ? { link: anchor.explorerUrl } : {}) }
  ];

  const run: RunFile = {
    runId: i.purchaseId,
    generatedAt: i.clock().toISOString(),
    scenario: i.scenario,
    narrative: ["Verified", "Blocked", "Rerouted", "Paid", "Proven"],
    buyer: { agentId: i.buyer.agentId, badge: i.buyer.badge, card: i.buyer.card, cardHash: hashCanonical(i.buyer.card), verification: buyerVerification },
    // The mandate records how the principal was verified when it was issued; the run shows
    // whether the store's live identity gate enforced it for this purchase (same as the integration pill).
    principal: { ...m.principalVerification, mode: integrations.find((x) => x.name.startsWith("Principal"))?.mode ?? m.principalVerification.mode },
    mandate: m, mandateHash: mHash, spentBefore: i.spentBefore, remainingAfter: remainingBudget(m, i.spentBefore + spentNow),
    route: routeResult,
    purchase: { purchaseId: i.purchaseId, state: sm.state, approval: { required: approvalRequired, approvedBy } },
    settlement: payment ? stripPayment(payment) : null,
    delivery: delivery ? { ok: delivery.ok, mode: delivery.mode, evidenceHash: delivery.evidenceHash, reference: delivery.reference } : null,
    passport, events, chain: { ok: true, head: chainCheck.head, count: chainCheck.count }, anchor, reputation, integrations,
    secretIssued: !!delivery?.secret
  };
  return { run, secret: delivery?.secret ?? null, log };
}

/** Keep the fulfilment receipt (a code) out of shareable files: only a hash of it. */
function stripPayment(p: PaymentOutcome): PaymentOutcome {
  const { providerReceipt, detail, ...rest } = p as any;
  return { ...rest, ...(providerReceipt ? { providerReceiptHash: hashCanonical(providerReceipt) } : {}) };
}

export type StepStatus = "done" | "failed" | "skipped";

/**
 * The one-line story of a run. Each step says done, failed or skipped explicitly, so the summary
 * stays truthful when colours are stripped (logs, recordings): a failed payment never reads "Paid".
 */
export function summarySteps(run: RunFile): { name: string; status: StepStatus }[] {
  const verified = run.buyer.verification.verified;
  const refused = run.route.considered.some((p) => p.rejected);
  const drifted = run.route.considered.some((p) => p.decision.code === "QUOTE_INCREASED");
  return [
    { name: "Verified", status: verified ? "done" : "failed" },
    { name: "Blocked", status: refused ? "done" : "skipped" },
    { name: "Rerouted", status: drifted ? (run.route.selected ? "done" : "failed") : "skipped" },
    { name: "Paid", status: run.settlement ? (run.settlement.ok ? "done" : "failed") : "skipped" },
    { name: "Proven", status: run.chain.ok ? "done" : "failed" },
  ];
}

/**
 * The principal's ID proof is REAL only when this run read the live store's grant for the badge and
 * it was valid, and a REAL payment then went through the store's identity gate. Otherwise the
 * mandate's own (SIMULATED) statement is shown.
 */
export function principalIntegration(m: Mandate, payment: PaymentOutcome | null, pc: PrincipalCheck | null): Integration {
  const name = "Principal: Concordium ID ZK proof";
  if (payment?.mode === "REAL" && payment.ok && pc?.valid) {
    return { name, mode: "REAL", verified: true, evidence: `store grant for this badge valid until ${pc.expiresAt ?? "?"} (owner's ID proof verified by the store against testnet; paying wallet bound to the grant), read live via ${pc.source}` };
  }
  // The mandate's own mode is self-declared: a REAL claim without live evidence is shown as unconfirmed.
  return { name, mode: m.principalVerification.mode, ...(m.principalVerification.mode === "REAL" ? { verified: false } : {}), evidence: `statement ${m.principalVerification.statement}${pc && !pc.valid ? `; live store grant not valid (${pc.source})` : ""}` };
}
