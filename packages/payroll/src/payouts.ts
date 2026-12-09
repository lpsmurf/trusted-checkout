/**
 * Mandated payouts: the same trust layer as checkout, in the other direction.
 * An employer agent (registered in the Agent Registry) pays verified recipients under a
 * bounded payout mandate. Every recipient gets a policy decision with a stable code; blocked
 * recipients are held, the rest are paid; every decision and transfer is a hash-chained audit
 * event; the batch ends in a Payout Passport whose chain head can be anchored on testnet.
 * Recipients are pseudonymous (employeeRef); no names or identity attributes anywhere.
 */
import { readFileSync } from "node:fs";
import {
  AccountAddress, AccountTransactionType, CcdAmount, TransactionExpiry, signTransaction, type AccountTransaction
} from "@concordium/web-sdk";
import type { AnchorResult, AuditEvent, AuditSink, IntegrationMode } from "@trusted-checkout/shared";
import { hashCanonical, ccdExplorerTx } from "@trusted-checkout/shared";
import { formatMoney } from "@trusted-checkout/policy-engine";
import { verifyChain } from "@trusted-checkout/audit-passport";
import { grpcClient, loadSigner, verifyTransaction, type ChainSigner } from "@trusted-checkout/settlement";

export const PAYOUT_POLICY_VERSION = "tc-payout-policy/1.0.0";

export interface PayoutMandate {
  id: string;
  version: 1;
  /** pseudonymous reference to the verified employer principal (no PII) */
  principalRef: string;
  employerAgentId: string;
  asset: "CCD";
  decimals: 6;
  maxPerRecipient: number;  // minor units
  batchCap: number;         // minor units
  humanApprovalAbove: number; // batch total above this needs a human
  requiredStatement: string;
  requireEmploymentCredential: boolean;
  issuedAt: string;
  expiresAt: string;
  revoked: boolean;
}

export interface PayoutRecipient {
  employeeRef: string;         // employer-local pseudonym
  payoutAccount: string;       // Concordium account (base58)
  amount: number;              // minor units
  /** recipient's proof material: a presentation (REAL verifier) or a fixture (SIMULATED) */
  proof: { presentation?: string; challenge?: string; fixture?: { verified: boolean; statement: string; expiresAt: string } };
  employmentCredentialRef?: string;
}

export interface RecipientVerification {
  verified: boolean;
  mode: IntegrationMode;
  statement: string | null;
  proofHash: string | null;
  expiresAt: string | null;
  source: string;
  issues: string[];
}

export interface RecipientVerifier {
  readonly mode: IntegrationMode;
  verify(r: PayoutRecipient, now: Date): Promise<RecipientVerification>;
}

export type PayoutCode =
  | "ALLOWED" | "MANDATE_INVALID" | "MANDATE_EXPIRED" | "MANDATE_REVOKED" | "EMPLOYER_NOT_VERIFIED"
  | "DUPLICATE_RECIPIENT" | "INVALID_PAYOUT_ACCOUNT" | "INVALID_AMOUNT" | "RECIPIENT_NOT_VERIFIED"
  | "GRANT_EXPIRED" | "STATEMENT_MISMATCH" | "EMPLOYMENT_CREDENTIAL_REQUIRED" | "OVER_RECIPIENT_CAP"
  | "OVER_BATCH_CAP" | "HUMAN_APPROVAL_REQUIRED";

export interface PayoutDecision {
  employeeRef: string;
  payoutAccount: string;
  amount: number;
  allowed: boolean;
  code: PayoutCode;
  reason: string;
  verification: RecipientVerification;
}

export interface PayoutTransferResult {
  employeeRef: string;
  ok: boolean;
  mode: IntegrationMode;
  txHash: string | null;
  explorerUrl: string | null;
  verifiedOnChain: boolean;
  reference?: string;
  error?: string;
}

export interface PayoutAdapter {
  readonly mode: IntegrationMode;
  transfer(t: { batchId: string; employeeRef: string; to: string; amount: number }): Promise<PayoutTransferResult>;
}

export interface PayoutPassport {
  passportVersion: 1;
  kind: "payout-batch";
  batchId: string;
  planHash: string;
  mandateHash: string;
  policyVersion: string;
  employerAgentId: string;
  employerVerification: { verified: boolean; mode: IntegrationMode; source: string };
  recipients: { employeeRef: string; amount: number; code: PayoutCode; reason: string; verificationMode: IntegrationMode; proofHash: string | null; paid: boolean; txHash: string | null; transferMode: IntegrationMode | null; verifiedOnChain: boolean }[];
  totals: { requested: number; approved: number; paid: number; blocked: number; asset: string };
  eventChainHead: string;
  eventCount: number;
  anchor: AnchorResult | null;
  generatedAt: string;
}

const B58 = /^[1-9A-HJ-NP-Za-km-z]{50}$/;
const isIso = (s: unknown) => typeof s === "string" && !Number.isNaN(Date.parse(s));
const fm = (n: number) => formatMoney(n, 6, "CCD");

export function validatePayoutMandate(m: unknown): { ok: true; mandate: PayoutMandate } | { ok: false; errors: string[] } {
  const e: string[] = [];
  const x = m as any;
  if (!x || typeof x !== "object") return { ok: false, errors: ["mandate must be an object"] };
  if (x.version !== 1) e.push("version must be 1");
  for (const k of ["id", "principalRef", "employerAgentId", "requiredStatement"]) if (typeof x[k] !== "string" || !x[k].trim()) e.push(`${k} required`);
  if (typeof x.principalRef === "string" && /[@\s]/.test(x.principalRef)) e.push("principalRef must be a pseudonymous reference");
  if (x.asset !== "CCD" || x.decimals !== 6) e.push("asset must be CCD with 6 decimals");
  for (const k of ["maxPerRecipient", "batchCap", "humanApprovalAbove"]) if (!Number.isSafeInteger(x[k]) || x[k] <= 0) e.push(`${k} must be a positive integer (minor units)`);
  if (Number.isSafeInteger(x.maxPerRecipient) && Number.isSafeInteger(x.batchCap) && x.maxPerRecipient > x.batchCap) e.push("maxPerRecipient cannot exceed batchCap");
  if (!isIso(x.issuedAt) || !isIso(x.expiresAt) || Date.parse(x.expiresAt) <= Date.parse(x.issuedAt)) e.push("issuedAt/expiresAt invalid");
  if (typeof x.requireEmploymentCredential !== "boolean" || typeof x.revoked !== "boolean") e.push("requireEmploymentCredential and revoked must be booleans");
  return e.length ? { ok: false, errors: e } : { ok: true, mandate: x as PayoutMandate };
}

/**
 * Per-recipient decisions, in employeeRef order (deterministic). Blocks a recipient instead of
 * failing the whole batch; batch cap is applied cumulatively over allowed recipients.
 */
export async function planPayouts(input: {
  mandate: PayoutMandate; employerVerified: boolean; recipients: PayoutRecipient[]; verifier: RecipientVerifier;
  now: Date; audit: AuditSink; batchKey: string; humanApproved?: boolean;
}): Promise<{ batchId: string; planHash: string; decisions: PayoutDecision[]; held: boolean; heldReason: string | null }> {
  const { mandate: m, now, audit } = input;
  const batchId = `payout-${input.batchKey}`;
  const mv = validatePayoutMandate(m);
  const mandateProblem: [PayoutCode, string] | null =
    !mv.ok ? ["MANDATE_INVALID", mv.errors.join("; ")]
    : m.revoked ? ["MANDATE_REVOKED", "The payout mandate was revoked."]
    : now < new Date(m.issuedAt) || now >= new Date(m.expiresAt) ? ["MANDATE_EXPIRED", `The payout mandate is valid ${m.issuedAt} to ${m.expiresAt}.`]
    : !input.employerVerified ? ["EMPLOYER_NOT_VERIFIED", "The employer agent is not verified in the Agent Registry."]
    : null;

  const sorted = [...input.recipients].sort((a, b) => (a.employeeRef < b.employeeRef ? -1 : a.employeeRef > b.employeeRef ? 1 : 0));
  const seen = new Set<string>();
  let approvedTotal = 0;
  const decisions: PayoutDecision[] = [];
  for (const r of sorted) {
    const verification = mandateProblem ? { verified: false, mode: input.verifier.mode, statement: null, proofHash: null, expiresAt: null, source: "not checked", issues: [] } : await input.verifier.verify(r, now);
    const deny = (code: PayoutCode, reason: string) => ({ allowed: false, code, reason });
    let d: { allowed: boolean; code: PayoutCode; reason: string };
    if (mandateProblem) d = deny(...mandateProblem);
    else if (seen.has(r.employeeRef)) d = deny("DUPLICATE_RECIPIENT", `Recipient ${r.employeeRef} appears twice in the batch.`);
    else if (!B58.test(r.payoutAccount ?? "") || !(() => { try { AccountAddress.fromBase58(r.payoutAccount); return true; } catch { return false; } })()) d = deny("INVALID_PAYOUT_ACCOUNT", "Payout account is not a valid Concordium account address.");
    else if (!Number.isSafeInteger(r.amount) || r.amount <= 0) d = deny("INVALID_AMOUNT", "Amount must be a positive integer in minor units.");
    else if (!verification.verified) d = deny("RECIPIENT_NOT_VERIFIED", `Recipient proof did not verify [${verification.mode}]: ${verification.issues.join("; ") || verification.source}.`);
    else if (verification.expiresAt && new Date(verification.expiresAt) <= now) d = deny("GRANT_EXPIRED", `Recipient grant expired at ${verification.expiresAt}; recipient must prove again.`);
    else if (verification.statement !== m.requiredStatement) d = deny("STATEMENT_MISMATCH", `Recipient proved "${verification.statement}" but the mandate requires "${m.requiredStatement}".`);
    else if (m.requireEmploymentCredential && !r.employmentCredentialRef?.trim()) d = deny("EMPLOYMENT_CREDENTIAL_REQUIRED", "The mandate requires an issuer-backed employment credential reference.");
    else if (r.amount > m.maxPerRecipient) d = deny("OVER_RECIPIENT_CAP", `${fm(r.amount)} exceeds the per-recipient cap of ${fm(m.maxPerRecipient)}.`);
    else if (approvedTotal + r.amount > m.batchCap) d = deny("OVER_BATCH_CAP", `${fm(r.amount)} would take the batch to ${fm(approvedTotal + r.amount)}, over the cap of ${fm(m.batchCap)}.`);
    else { d = { allowed: true, code: "ALLOWED", reason: `Verified recipient, ${fm(r.amount)} within the per-recipient cap of ${fm(m.maxPerRecipient)}.` }; approvedTotal += r.amount; }
    seen.add(r.employeeRef);
    decisions.push({ employeeRef: r.employeeRef, payoutAccount: r.payoutAccount, amount: r.amount, ...d, verification });
    audit.append(batchId, d.allowed ? "payout.allowed" : "payout.blocked", {
      employeeRef: r.employeeRef, amount: Number.isSafeInteger(r.amount) ? r.amount : null, asset: m.asset, code: d.code, reason: d.reason,
      verificationMode: verification.mode, proofHash: verification.proofHash, policyVersion: PAYOUT_POLICY_VERSION
    });
  }
  const held = approvedTotal > m.humanApprovalAbove && !input.humanApproved;
  const heldReason = held ? `Batch total ${fm(approvedTotal)} is above the human-approval threshold of ${fm(m.humanApprovalAbove)}.` : null;
  if (held) audit.append(batchId, "payout.batch_held", { code: "HUMAN_APPROVAL_REQUIRED", reason: heldReason!, approvedTotal });
  const planHash = hashCanonical({
    batchId, mandateHash: hashCanonical(m), policyVersion: PAYOUT_POLICY_VERSION,
    transfers: decisions.filter((d) => d.allowed).map((d) => ({ employeeRef: d.employeeRef, to: d.payoutAccount, amount: d.amount, asset: m.asset }))
  });
  audit.append(batchId, "payout.planned", { planHash, approvedCount: decisions.filter((d) => d.allowed).length, blockedCount: decisions.filter((d) => !d.allowed).length, approvedTotal, held });
  return { batchId, planHash, decisions, held, heldReason };
}

/** Executes the allowed transfers once per (batchId, employeeRef). Never retries an uncertain transfer. */
export async function executePayouts(input: { batchId: string; decisions: PayoutDecision[]; adapter: PayoutAdapter; audit: AuditSink; alreadyPaid?: ReadonlySet<string> }): Promise<PayoutTransferResult[]> {
  const out: PayoutTransferResult[] = [];
  for (const d of input.decisions.filter((x) => x.allowed)) {
    if (input.alreadyPaid?.has(`${input.batchId}:${d.employeeRef}`)) {
      input.audit.append(input.batchId, "payout.skipped_duplicate", { employeeRef: d.employeeRef });
      continue;
    }
    input.audit.append(input.batchId, "payout.transfer_pending", { employeeRef: d.employeeRef, amount: d.amount, mode: input.adapter.mode });
    let r: PayoutTransferResult;
    try { r = await input.adapter.transfer({ batchId: input.batchId, employeeRef: d.employeeRef, to: d.payoutAccount, amount: d.amount }); }
    catch (e) { r = { employeeRef: d.employeeRef, ok: false, mode: input.adapter.mode, txHash: null, explorerUrl: null, verifiedOnChain: false, error: `UNCERTAIN: ${(e as Error).message}; not retried` }; }
    input.audit.append(input.batchId, r.ok ? "payout.paid" : "payout.failed", {
      employeeRef: d.employeeRef, amount: d.amount, mode: r.mode, txHash: r.txHash, verifiedOnChain: r.verifiedOnChain, reference: r.reference ?? null, error: r.error ?? null
    });
    out.push(r);
  }
  return out;
}

export function buildPayoutPassport(i: {
  batchId: string; planHash: string; mandate: PayoutMandate; employerVerification: PayoutPassport["employerVerification"];
  decisions: PayoutDecision[]; transfers: PayoutTransferResult[]; events: AuditEvent[]; anchor: AnchorResult | null; generatedAt: string;
}): PayoutPassport {
  const v = verifyChain(i.events);
  if (!v.ok) throw new Error(`audit chain invalid at ${v.index}: ${v.reason}`);
  const byRef = new Map(i.transfers.map((t) => [t.employeeRef, t]));
  const recipients = i.decisions.map((d) => {
    const t = byRef.get(d.employeeRef);
    return { employeeRef: d.employeeRef, amount: d.amount, code: d.code, reason: d.reason, verificationMode: d.verification.mode, proofHash: d.verification.proofHash, paid: !!t?.ok, txHash: t?.txHash ?? null, transferMode: t?.mode ?? null, verifiedOnChain: !!t?.verifiedOnChain };
  });
  const sum = (xs: { amount: number }[]) => xs.reduce((a, b) => a + (Number.isSafeInteger(b.amount) ? b.amount : 0), 0);
  return {
    passportVersion: 1, kind: "payout-batch", batchId: i.batchId, planHash: i.planHash, mandateHash: hashCanonical(i.mandate), policyVersion: PAYOUT_POLICY_VERSION,
    employerAgentId: i.mandate.employerAgentId, employerVerification: i.employerVerification, recipients,
    totals: { requested: sum(i.decisions), approved: sum(i.decisions.filter((d) => d.allowed)), paid: sum(recipients.filter((r) => r.paid)), blocked: i.decisions.filter((d) => !d.allowed).length, asset: i.mandate.asset },
    eventChainHead: v.head, eventCount: v.count, anchor: i.anchor, generatedAt: i.generatedAt
  };
}

// ---- adapters -------------------------------------------------------------------------

/** Fixture-based recipient proofs. Clearly SIMULATED: no Concordium ID proof is checked. */
export class SimulatedRecipientVerifier implements RecipientVerifier {
  readonly mode = "SIMULATED" as const;
  async verify(r: PayoutRecipient): Promise<RecipientVerification> {
    const f = r.proof.fixture;
    if (!f) return { verified: false, mode: this.mode, statement: null, proofHash: null, expiresAt: null, source: "fixture (SIMULATED)", issues: ["no proof supplied"] };
    return { verified: f.verified, mode: this.mode, statement: f.statement, proofHash: hashCanonical({ employeeRef: r.employeeRef, fixture: f }), expiresAt: f.expiresAt, source: "fixture (SIMULATED)", issues: f.verified ? [] : ["fixture proof does not verify"] };
  }
}

/**
 * REAL: verifies a Concordium ID verifiable presentation with the same verifier the store uses
 * (packages/identity ConcordiumPresentationVerifier, injected to avoid a dependency cycle).
 */
export class PresentationRecipientVerifier implements RecipientVerifier {
  readonly mode = "REAL" as const;
  constructor(private v: { verify(json: string, challenge: string): Promise<{ ok: boolean; reason?: string; presentationHash: string }> }, private statement: string, private ttlHours = 24) {}
  async verify(r: PayoutRecipient, now: Date): Promise<RecipientVerification> {
    if (!r.proof.presentation || !r.proof.challenge) return { verified: false, mode: this.mode, statement: null, proofHash: null, expiresAt: null, source: "Concordium ID presentation", issues: ["no presentation supplied"] };
    const res = await this.v.verify(r.proof.presentation, r.proof.challenge);
    return { verified: res.ok, mode: this.mode, statement: res.ok ? this.statement : null, proofHash: res.presentationHash, expiresAt: new Date(now.getTime() + this.ttlHours * 3600_000).toISOString(), source: "Concordium ID presentation verified against testnet", issues: res.ok ? [] : [res.reason ?? "invalid"] };
  }
}

export class SimulatedPayoutAdapter implements PayoutAdapter {
  readonly mode = "SIMULATED" as const;
  async transfer(t: { batchId: string; employeeRef: string; to: string; amount: number }): Promise<PayoutTransferResult> {
    return { employeeRef: t.employeeRef, ok: true, mode: this.mode, txHash: null, explorerUrl: null, verifiedOnChain: false, reference: `sim-payout-${hashCanonical(t).slice(0, 16)}` };
  }
}

/** REAL: a CCD transfer from the employer's account, waited for and read back from the chain. */
export class ConcordiumTransferAdapter implements PayoutAdapter {
  readonly mode = "REAL" as const;
  constructor(private signer: ChainSigner, private client: ReturnType<typeof grpcClient>) {}
  async transfer(t: { batchId: string; employeeRef: string; to: string; amount: number }): Promise<PayoutTransferResult> {
    const nonce = await this.client.getNextAccountNonce(this.signer.address);
    const tx: AccountTransaction = {
      header: { sender: this.signer.address, nonce: nonce.nonce, expiry: TransactionExpiry.futureMinutes(5) },
      type: AccountTransactionType.Transfer,
      payload: { amount: CcdAmount.fromMicroCcd(BigInt(t.amount)), toAddress: AccountAddress.fromBase58(t.to) }
    };
    const sig = await signTransaction(tx, this.signer.signer);
    const hash = await this.client.sendAccountTransaction(tx, sig);
    const txHash = (hash as any).toString?.() ?? String(hash);
    await this.client.waitForTransactionFinalization(hash);
    const v = await verifyTransaction(this.client as any, txHash);
    return { employeeRef: t.employeeRef, ok: v.finalized && v.success, mode: this.mode, txHash, explorerUrl: ccdExplorerTx(txHash), verifiedOnChain: v.finalized && v.success, error: v.success ? undefined : `transfer not successful: ${v.summaryType ?? "unknown"}` };
  }
}

export function makePayoutAdapterFromEnv(env: Record<string, string | undefined> = process.env): { adapter: PayoutAdapter; why: string } {
  if ((env.PAYOUT_MODE ?? "").toLowerCase() !== "real") return { adapter: new SimulatedPayoutAdapter(), why: "SIMULATED: PAYOUT_MODE is not 'real'" };
  const walletPath = env.PAYOUT_WALLET ?? env.OWNER_WALLET;
  if (!walletPath && !(env.PAYOUT_ACCOUNT && env.PAYOUT_PRIVATE_KEY)) return { adapter: new SimulatedPayoutAdapter(), why: "SIMULATED: PAYOUT_MODE=real but no PAYOUT_WALLET/OWNER_WALLET or PAYOUT_ACCOUNT+PAYOUT_PRIVATE_KEY" };
  const signer = loadSigner({ walletPath, address: env.PAYOUT_ACCOUNT, privateKey: env.PAYOUT_PRIVATE_KEY });
  return { adapter: new ConcordiumTransferAdapter(signer, grpcClient(env.CONCORDIUM_NODE_URL)), why: `REAL: CCD transfers from ${signer.address.address} on Concordium testnet` };
}

export const loadJson = <T>(p: string): T => JSON.parse(readFileSync(p, "utf8")) as T;
