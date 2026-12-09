import { hashCanonical } from "@trusted-checkout/shared";
import type {
  AccountabilityPassport, AnchorResult, AuditEvent, Mandate, PurchaseState, RouteResult, SettlementResult
} from "@trusted-checkout/shared";
import { verifyChain } from "./chain.js";

export interface BuildPassportInput {
  purchaseId: string;
  mandate: Mandate;
  mandateHash: string;
  policyVersion: string;
  route: RouteResult;
  payment: SettlementResult | null;
  deliveryEvidenceHash: string | null;
  finalState: PurchaseState;
  events: AuditEvent[];
  anchor: AnchorResult | null;
  generatedAt: string;
}

/** Builds the Accountability Passport. Contains no PII; throws if the event chain does not verify. */
export function buildPassport(input: BuildPassportInput): AccountabilityPassport {
  const v = verifyChain(input.events);
  if (!v.ok) throw new Error(`buildPassport: audit chain invalid at index ${v.index} (${v.eventId}): ${v.reason}`);
  const sel = input.route.selected;
  const pv = input.mandate.principalVerification;
  return {
    passportVersion: 1,
    purchaseId: input.purchaseId,
    buyerAgentId: input.mandate.buyerAgentId,
    sellerAgentId: sel ? sel.sellerAgentId : null,
    principalVerification: { method: pv.method, statement: pv.statement, proofHash: pv.proofHash, mode: pv.mode },
    mandateHash: input.mandateHash,
    policyVersion: input.policyVersion,
    providersConsidered: input.route.considered.map((p) => ({
      sellerAgentId: p.sellerAgentId,
      sellerName: p.sellerName,
      verified: p.verification.verified,
      verificationMode: p.verification.mode,
      rejected: p.rejected,
      code: p.decision.code,
      reason: p.rejectionReason
    })),
    selectedProvider: sel ? sel.sellerAgentId : null,
    originalQuote: sel ? structuredClone(sel.originalQuote) : null,
    finalQuote: sel ? structuredClone(sel.finalQuote) : null,
    payment: input.payment ? structuredClone(input.payment) : null,
    deliveryEvidenceHash: input.deliveryEvidenceHash,
    finalState: input.finalState,
    eventChainHead: v.head,
    eventCount: v.count,
    anchor: input.anchor ? structuredClone(input.anchor) : null,
    generatedAt: input.generatedAt
  };
}

export const passportHash = (p: AccountabilityPassport): string => hashCanonical(p);

const HEX64 = /^[0-9a-f]{64}$/;
const STATES: PurchaseState[] = ["requested", "approved", "payment_pending", "paid", "delivered", "completed", "blocked", "payment_failed", "delivery_failed", "refund_pending", "refunded"];
const MODES = ["REAL", "SIMULATED"];
const POLICY_CODES = ["ALLOWED", "MANDATE_INVALID", "MANDATE_EXPIRED", "MANDATE_REVOKED", "CATEGORY_NOT_ALLOWED", "OVER_PER_PURCHASE_LIMIT", "OVER_TOTAL_BUDGET", "SELLER_NOT_VERIFIED", "QUOTE_INCREASED", "QUOTE_EXPIRED", "ASSET_MISMATCH", "HUMAN_APPROVAL_REQUIRED", "DUPLICATE_REQUEST"];
const CATEGORIES = ["esim", "airtime", "gift_card", "paid_api"];

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => v !== null && typeof v === "object" && !Array.isArray(v);
const isStr = (v: unknown): v is string => typeof v === "string";
const isStrOrNull = (v: unknown) => v === null || isStr(v);
const isIso = (v: unknown) => isStr(v) && !Number.isNaN(Date.parse(v));
const isInt = (v: unknown) => typeof v === "number" && Number.isSafeInteger(v);

function checkMoney(m: unknown, path: string, errs: string[]) {
  if (!isObj(m)) return void errs.push(`${path}: must be an object`);
  if (!isInt(m.amount) || (m.amount as number) < 0) errs.push(`${path}.amount: must be a non-negative integer (minor units)`);
  if (!isStr(m.asset)) errs.push(`${path}.asset: must be a string`);
  if (!isInt(m.decimals) || (m.decimals as number) < 0) errs.push(`${path}.decimals: must be a non-negative integer`);
}

function checkQuote(q: unknown, path: string, errs: string[]) {
  if (q === null) return;
  if (!isObj(q)) return void errs.push(`${path}: must be an object or null`);
  for (const k of ["quoteId", "sellerAgentId", "productId", "description", "payTo"]) if (!isStr(q[k])) errs.push(`${path}.${k}: must be a string`);
  if (!CATEGORIES.includes(q.category as string)) errs.push(`${path}.category: invalid`);
  if (!isIso(q.expiresAt)) errs.push(`${path}.expiresAt: must be ISO 8601`);
  checkMoney(q.price, `${path}.price`, errs);
}

/** Structural schema check for AccountabilityPassport v1. */
export function validatePassport(p: unknown): { ok: true } | { ok: false; errors: string[] } {
  const errs: string[] = [];
  if (!isObj(p)) return { ok: false, errors: ["passport: must be an object"] };
  if (p.passportVersion !== 1) errs.push("passportVersion: must be 1");
  for (const k of ["purchaseId", "buyerAgentId", "policyVersion"]) if (!isStr(p[k]) || !(p[k] as string)) errs.push(`${k}: must be a non-empty string`);
  if (!isStrOrNull(p.sellerAgentId)) errs.push("sellerAgentId: must be string or null");
  if (!isStrOrNull(p.selectedProvider)) errs.push("selectedProvider: must be string or null");
  if (!isStr(p.mandateHash) || !HEX64.test(p.mandateHash)) errs.push("mandateHash: must be 64 lowercase hex");
  if (!isStr(p.eventChainHead) || !HEX64.test(p.eventChainHead)) errs.push("eventChainHead: must be 64 lowercase hex");
  if (!isInt(p.eventCount) || (p.eventCount as number) < 0) errs.push("eventCount: must be a non-negative integer");
  if (!(p.deliveryEvidenceHash === null || (isStr(p.deliveryEvidenceHash) && HEX64.test(p.deliveryEvidenceHash)))) errs.push("deliveryEvidenceHash: must be 64 hex or null");
  if (!STATES.includes(p.finalState as PurchaseState)) errs.push("finalState: invalid purchase state");
  if (!isIso(p.generatedAt)) errs.push("generatedAt: must be ISO 8601");

  const pv = p.principalVerification;
  if (!isObj(pv)) errs.push("principalVerification: must be an object");
  else {
    if (!["concordium-id-zk", "none"].includes(pv.method as string)) errs.push("principalVerification.method: invalid");
    if (!isStr(pv.statement)) errs.push("principalVerification.statement: must be a string");
    if (!isStrOrNull(pv.proofHash)) errs.push("principalVerification.proofHash: must be string or null");
    if (!MODES.includes(pv.mode as string)) errs.push("principalVerification.mode: invalid");
    const extra = Object.keys(pv).filter((k) => !["method", "statement", "proofHash", "mode"].includes(k));
    if (extra.length) errs.push(`principalVerification: unexpected keys ${extra.join(",")} (no identity attributes allowed)`);
  }

  if (!Array.isArray(p.providersConsidered)) errs.push("providersConsidered: must be an array");
  else p.providersConsidered.forEach((x, i) => {
    const path = `providersConsidered[${i}]`;
    if (!isObj(x)) return void errs.push(`${path}: must be an object`);
    if (!isStr(x.sellerAgentId)) errs.push(`${path}.sellerAgentId: must be a string`);
    if (!isStr(x.sellerName)) errs.push(`${path}.sellerName: must be a string`);
    if (typeof x.verified !== "boolean") errs.push(`${path}.verified: must be boolean`);
    if (!MODES.includes(x.verificationMode as string)) errs.push(`${path}.verificationMode: invalid`);
    if (typeof x.rejected !== "boolean") errs.push(`${path}.rejected: must be boolean`);
    if (!POLICY_CODES.includes(x.code as string)) errs.push(`${path}.code: invalid policy code`);
    if (!isStrOrNull(x.reason)) errs.push(`${path}.reason: must be string or null`);
  });

  checkQuote(p.originalQuote, "originalQuote", errs);
  checkQuote(p.finalQuote, "finalQuote", errs);

  const pay = p.payment;
  if (pay !== null) {
    if (!isObj(pay)) errs.push("payment: must be an object or null");
    else {
      if (typeof pay.ok !== "boolean") errs.push("payment.ok: must be boolean");
      if (!MODES.includes(pay.mode as string)) errs.push("payment.mode: invalid");
      if (!isStr(pay.purchaseId)) errs.push("payment.purchaseId: must be a string");
      checkMoney(pay.amount, "payment.amount", errs);
      if (!isStr(pay.payTo)) errs.push("payment.payTo: must be a string");
      if (!isStrOrNull(pay.txHash)) errs.push("payment.txHash: must be string or null");
      if (!isStrOrNull(pay.explorerUrl)) errs.push("payment.explorerUrl: must be string or null");
      if (typeof pay.verifiedOnChain !== "boolean") errs.push("payment.verifiedOnChain: must be boolean");
    }
  }

  const a = p.anchor;
  if (a !== null) {
    if (!isObj(a)) errs.push("anchor: must be an object or null");
    else {
      if (!MODES.includes(a.mode as string)) errs.push("anchor.mode: invalid");
      if (!isStr(a.chainHead) || !HEX64.test(a.chainHead)) errs.push("anchor.chainHead: must be 64 hex");
      if (!isStrOrNull(a.txHash)) errs.push("anchor.txHash: must be string or null");
      if (!isStrOrNull(a.explorerUrl)) errs.push("anchor.explorerUrl: must be string or null");
      if (typeof a.verifiedOnChain !== "boolean") errs.push("anchor.verifiedOnChain: must be boolean");
      if (!isStr(a.network)) errs.push("anchor.network: must be a string");
      // Consistency: the anchor must commit to this passport's chain, and a chain claim needs a REAL tx.
      if (isStr(a.chainHead) && isStr(p.eventChainHead) && a.chainHead !== p.eventChainHead) errs.push("anchor.chainHead: must equal eventChainHead");
      if (a.verifiedOnChain === true && (a.mode !== "REAL" || !isStr(a.txHash) || !HEX64.test(a.txHash))) errs.push("anchor: verifiedOnChain requires mode REAL and a 64-hex txHash");
    }
  }
  if (isObj(pay) && pay.verifiedOnChain === true && (pay.mode !== "REAL" || !isStr(pay.txHash) || !HEX64.test(pay.txHash))) {
    errs.push("payment: verifiedOnChain requires mode REAL and a 64-hex txHash");
  }
  if (isObj(pay) && pay.mode === "SIMULATED" && pay.txHash !== null && pay.txHash !== undefined) errs.push("payment: a SIMULATED payment must not carry a txHash");
  return errs.length ? { ok: false, errors: errs } : { ok: true };
}
