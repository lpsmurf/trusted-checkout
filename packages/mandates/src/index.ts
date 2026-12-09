import { hashCanonical } from "@trusted-checkout/shared";
import type { Mandate, MerchantCategory } from "@trusted-checkout/shared";

export const MERCHANT_CATEGORIES: readonly MerchantCategory[] = ["esim", "airtime", "gift_card", "paid_api"];

export type MandateValidation = { ok: true; mandate: Mandate } | { ok: false; errors: string[] };
export type MandateStatus = "active" | "expired" | "revoked" | "not_yet_valid";

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const isNonEmptyString = (v: unknown): v is string => typeof v === "string" && v.trim().length > 0;
const isMinor = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v >= 0;
const parseIso = (v: unknown): number | null => {
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}T/.test(v)) return null;
  const t = Date.parse(v);
  return Number.isNaN(t) ? null : t;
};

/** Manual, field-by-field validation. Returns a defensive copy on success. */
export function validateMandate(input: unknown): MandateValidation {
  const errors: string[] = [];
  if (!isObj(input)) return { ok: false, errors: ["mandate must be an object"] };
  const m = input;

  if (!isNonEmptyString(m.id)) errors.push("id must be a non-empty string");
  if (m.version !== 1) errors.push("version must be 1");

  if (!isNonEmptyString(m.principalRef)) errors.push("principalRef must be a non-empty string");
  else if (m.principalRef.includes("@") || /\s/.test(m.principalRef))
    errors.push("principalRef must be an opaque reference, not PII (no '@' or whitespace)");

  const pv = m.principalVerification;
  if (!isObj(pv)) errors.push("principalVerification must be an object");
  else {
    if (pv.method !== "concordium-id-zk" && pv.method !== "none") errors.push("principalVerification.method must be 'concordium-id-zk' or 'none'");
    if (typeof pv.statement !== "string") errors.push("principalVerification.statement must be a string");
    if (pv.proofHash !== null && !isNonEmptyString(pv.proofHash)) errors.push("principalVerification.proofHash must be a string or null");
    if (pv.mode !== "REAL" && pv.mode !== "SIMULATED") errors.push("principalVerification.mode must be 'REAL' or 'SIMULATED'");
  }

  if (!isNonEmptyString(m.buyerAgentId)) errors.push("buyerAgentId must be a non-empty string");
  if (!isNonEmptyString(m.asset)) errors.push("asset must be a non-empty string");
  if (!(typeof m.decimals === "number" && Number.isSafeInteger(m.decimals) && m.decimals >= 0 && m.decimals <= 18))
    errors.push("decimals must be an integer 0..18");

  if (!isMinor(m.maxPerPurchase)) errors.push("maxPerPurchase must be a non-negative safe integer (minor units)");
  if (!isMinor(m.totalBudget)) errors.push("totalBudget must be a non-negative safe integer (minor units)");
  if (!isMinor(m.humanApprovalAbove)) errors.push("humanApprovalAbove must be a non-negative safe integer (minor units)");
  if (isMinor(m.maxPerPurchase) && isMinor(m.totalBudget) && m.maxPerPurchase > m.totalBudget)
    errors.push("maxPerPurchase must not exceed totalBudget");

  if (!Array.isArray(m.allowedCategories) || m.allowedCategories.length === 0)
    errors.push("allowedCategories must be a non-empty array");
  else {
    for (const c of m.allowedCategories)
      if (!MERCHANT_CATEGORIES.includes(c as MerchantCategory)) errors.push(`allowedCategories contains unknown category ${JSON.stringify(c)}`);
    if (new Set(m.allowedCategories).size !== m.allowedCategories.length) errors.push("allowedCategories must not contain duplicates");
  }

  if (typeof m.requireVerifiedSeller !== "boolean") errors.push("requireVerifiedSeller must be a boolean");
  if (typeof m.allowQuoteIncrease !== "boolean") errors.push("allowQuoteIncrease must be a boolean");
  if (typeof m.revoked !== "boolean") errors.push("revoked must be a boolean");

  const issued = parseIso(m.issuedAt);
  const expires = parseIso(m.expiresAt);
  if (issued === null) errors.push("issuedAt must be an ISO 8601 date");
  if (expires === null) errors.push("expiresAt must be an ISO 8601 date");
  if (issued !== null && expires !== null && expires <= issued) errors.push("expiresAt must be after issuedAt");

  if (errors.length) return { ok: false, errors };
  const v = m as unknown as Mandate;
  return {
    ok: true,
    mandate: { ...v, principalVerification: { ...v.principalVerification }, allowedCategories: [...v.allowedCategories] },
  };
}

export const mandateHash = (m: Mandate): string => hashCanonical(m);

export function mandateStatus(m: Mandate, now: Date): MandateStatus {
  if (m.revoked) return "revoked";
  const t = now.getTime();
  if (t < Date.parse(m.issuedAt)) return "not_yet_valid";
  if (t >= Date.parse(m.expiresAt)) return "expired";
  return "active";
}

export const revokeMandate = (m: Mandate): Mandate => ({
  ...m,
  principalVerification: { ...m.principalVerification },
  allowedCategories: [...m.allowedCategories],
  revoked: true,
});

/** Remaining budget in minor units, never negative. */
export function remainingBudget(m: Mandate, spent: number): number {
  if (!Number.isSafeInteger(spent) || spent < 0) throw new RangeError("spent must be a non-negative safe integer");
  return Math.max(0, m.totalBudget - spent);
}

export const DEMO_BUYER_AGENT_ID = "ccd:testnet:cis8004:12802.0:JyP9Twictrjsu9cE8DdaH";
export const DEMO_PRINCIPAL_REF = "ccd-account:4d7218sWLK55SJjoiZy9vzcsuM6bxwUi1tbkeZ2VJCAQviMHf6";
const CCD = 1_000_000;

/** The demo mandate: CCD (6 decimals), 20 CCD per purchase, 50 CCD total, eSIM + airtime, valid 24 h. */
export function demoMandate(now: Date, overrides: Partial<Mandate> = {}): Mandate {
  const base: Mandate = {
    id: "mandate-demo-001",
    version: 1,
    principalRef: DEMO_PRINCIPAL_REF,
    principalVerification: {
      method: "concordium-id-zk",
      statement: "age>=18;nationality-not-in:BY,CU,IR,KP,RU,SY",
      proofHash: null,
      mode: "SIMULATED",
    },
    buyerAgentId: DEMO_BUYER_AGENT_ID,
    asset: "CCD",
    decimals: 6,
    maxPerPurchase: 20 * CCD,
    totalBudget: 50 * CCD,
    allowedCategories: ["esim", "airtime"],
    requireVerifiedSeller: true,
    allowQuoteIncrease: false,
    humanApprovalAbove: 15 * CCD,
    issuedAt: now.toISOString(),
    expiresAt: new Date(now.getTime() + 24 * 3600 * 1000).toISOString(),
    revoked: false,
  };
  return { ...base, ...overrides };
}
