import { createHash } from "node:crypto";
import { AccountAddress } from "@concordium/web-sdk";

export interface RegisteredPayrollAgent {
  /** Pseudonymous registry/badge reference; no employer identity attributes. */
  agentRef: string;
  registered: boolean;
}

export interface VerifiedRecipientGrant {
  /** Employer-local pseudonym. Do not put a name or other identity attribute here. */
  employeeRef: string;
  payoutAccount: string;
  amountAtomic: string;
  asset: string;
  identityPresentationHash: string;
  statement: string;
  issuedAt: number;
  expiresAt: number;
  /** Reference to an issuer-backed employment credential, not its attributes. */
  employmentCredentialRef?: string;
}

export interface PayrollPolicy {
  expectedAsset: string;
  requiredStatement: string;
  maxPerRecipientAtomic: string;
  maxBatchTotalAtomic: string;
  currentTimestamp: number;
  requireEmploymentCredential: boolean;
}

export interface PayrollTransferInstruction {
  employeeRef: string;
  to: string;
  amountAtomic: string;
  asset: string;
}

export interface PayrollVerificationReceipt {
  employeeRef: string;
  identityPresentationHash: string;
  statement: string;
  issuedAt: number;
  expiresAt: number;
  employmentCredentialRef?: string;
}

export interface PayrollPayoutPlan {
  batchId: string;
  planHash: string;
  employerAgentRef: string;
  totalAmountAtomic: string;
  asset: string;
  transfers: PayrollTransferInstruction[];
  verificationReceipts: PayrollVerificationReceipt[];
}

export type PayrollValidationCode =
  | "employer_not_registered"
  | "invalid_policy"
  | "employee_ref_required"
  | "duplicate_employee_ref"
  | "invalid_payout_account"
  | "invalid_amount"
  | "asset_mismatch"
  | "grant_not_yet_valid"
  | "grant_expired"
  | "invalid_grant_window"
  | "statement_mismatch"
  | "invalid_proof_hash"
  | "employment_credential_required"
  | "invalid_employment_credential_ref"
  | "recipient_cap_exceeded"
  | "batch_cap_exceeded";

export class PayrollValidationError extends Error {
  constructor(
    public readonly code: PayrollValidationCode,
    message: string,
    public readonly employeeRef?: string
  ) {
    super(message);
    this.name = "PayrollValidationError";
  }
}

const DECIMAL_INTEGER = /^(0|[1-9][0-9]*)$/;
const SHA256_HEX = /^[0-9a-fA-F]{64}$/;

function positiveAtomic(value: string, field: string): bigint {
  if (typeof value !== "string" || !DECIMAL_INTEGER.test(value) || value === "0") {
    throw new PayrollValidationError("invalid_policy", `${field} must be a positive decimal integer`);
  }
  return BigInt(value);
}

function recipientAmount(value: unknown, employeeRef: string): bigint {
  if (typeof value !== "string" || !DECIMAL_INTEGER.test(value) || value === "0") {
    throw new PayrollValidationError("invalid_amount", "amountAtomic must be a positive decimal integer", employeeRef);
  }
  return BigInt(value);
}

function requirePolicy(policy: PayrollPolicy): { perRecipient: bigint; batch: bigint } {
  if (
    !policy ||
    typeof policy.expectedAsset !== "string" || !policy.expectedAsset.trim() ||
    typeof policy.requiredStatement !== "string" || !policy.requiredStatement.trim() ||
    !Number.isSafeInteger(policy.currentTimestamp) || policy.currentTimestamp < 0 ||
    typeof policy.requireEmploymentCredential !== "boolean"
  ) {
    throw new PayrollValidationError("invalid_policy", "payroll policy fields are invalid");
  }
  return {
    perRecipient: positiveAtomic(policy.maxPerRecipientAtomic, "maxPerRecipientAtomic"),
    batch: positiveAtomic(policy.maxBatchTotalAtomic, "maxBatchTotalAtomic")
  };
}

/**
 * Validates privacy-preserving grants and returns a deterministic preview plan.
 * This function is pure: it performs no persistence, network calls, broadcasts, or transfers.
 */
export function createPayrollPayoutPlan(
  employer: RegisteredPayrollAgent,
  recipients: VerifiedRecipientGrant[],
  policy: PayrollPolicy
): PayrollPayoutPlan {
  if (!employer || employer.registered !== true || typeof employer.agentRef !== "string" || !employer.agentRef.trim()) {
    throw new PayrollValidationError("employer_not_registered", "a registered employer payroll agent is required");
  }
  if (!Array.isArray(recipients) || recipients.length === 0) {
    throw new PayrollValidationError("employee_ref_required", "at least one recipient is required");
  }

  const caps = requirePolicy(policy);
  const seen = new Set<string>();
  let total = 0n;

  const validated = recipients.map((grant) => {
    const employeeRef = typeof grant?.employeeRef === "string" ? grant.employeeRef.trim() : "";
    if (!employeeRef) throw new PayrollValidationError("employee_ref_required", "employeeRef must be nonempty");
    if (seen.has(employeeRef)) throw new PayrollValidationError("duplicate_employee_ref", "employeeRef must be unique", employeeRef);
    seen.add(employeeRef);

    let payoutAccount: string;
    try {
      payoutAccount = AccountAddress.fromBase58(grant.payoutAccount).address;
    } catch {
      throw new PayrollValidationError("invalid_payout_account", "payoutAccount is not a valid Concordium account", employeeRef);
    }

    const amount = recipientAmount(grant.amountAtomic, employeeRef);
    if (grant.asset !== policy.expectedAsset) throw new PayrollValidationError("asset_mismatch", "grant asset does not match policy", employeeRef);
    if (!Number.isSafeInteger(grant.issuedAt) || !Number.isSafeInteger(grant.expiresAt) || grant.issuedAt < 0 || grant.expiresAt < 0 || grant.expiresAt <= grant.issuedAt) {
      throw new PayrollValidationError("invalid_grant_window", "grant timestamps are invalid", employeeRef);
    }
    if (grant.issuedAt > policy.currentTimestamp) throw new PayrollValidationError("grant_not_yet_valid", "grant was issued in the future", employeeRef);
    if (grant.expiresAt <= policy.currentTimestamp) throw new PayrollValidationError("grant_expired", "grant is expired", employeeRef);
    if (grant.statement !== policy.requiredStatement) throw new PayrollValidationError("statement_mismatch", "grant statement does not match policy", employeeRef);
    if (typeof grant.identityPresentationHash !== "string" || !SHA256_HEX.test(grant.identityPresentationHash)) {
      throw new PayrollValidationError("invalid_proof_hash", "identityPresentationHash must be a SHA-256 hex digest", employeeRef);
    }

    const credentialRef = grant.employmentCredentialRef?.trim();
    if (grant.employmentCredentialRef !== undefined && !credentialRef) {
      throw new PayrollValidationError("invalid_employment_credential_ref", "employmentCredentialRef must be nonempty when supplied", employeeRef);
    }
    if (policy.requireEmploymentCredential && !credentialRef) {
      throw new PayrollValidationError("employment_credential_required", "an issuer-backed employment credential is required", employeeRef);
    }
    if (amount > caps.perRecipient) throw new PayrollValidationError("recipient_cap_exceeded", "recipient amount exceeds policy cap", employeeRef);
    total += amount;

    return {
      employeeRef,
      payoutAccount,
      amountAtomic: amount.toString(),
      asset: grant.asset,
      identityPresentationHash: grant.identityPresentationHash.toLowerCase(),
      statement: grant.statement,
      issuedAt: grant.issuedAt,
      expiresAt: grant.expiresAt,
      ...(credentialRef ? { employmentCredentialRef: credentialRef } : {})
    };
  }).sort((a, b) => a.employeeRef < b.employeeRef ? -1 : a.employeeRef > b.employeeRef ? 1 : 0);

  if (total > caps.batch) throw new PayrollValidationError("batch_cap_exceeded", "payroll total exceeds policy batch cap");

  const transfers: PayrollTransferInstruction[] = validated.map((grant) => ({
    employeeRef: grant.employeeRef,
    to: grant.payoutAccount,
    amountAtomic: grant.amountAtomic,
    asset: grant.asset
  }));
  const verificationReceipts: PayrollVerificationReceipt[] = validated.map((grant) => ({
    employeeRef: grant.employeeRef,
    identityPresentationHash: grant.identityPresentationHash,
    statement: grant.statement,
    issuedAt: grant.issuedAt,
    expiresAt: grant.expiresAt,
    ...(grant.employmentCredentialRef ? { employmentCredentialRef: grant.employmentCredentialRef } : {})
  }));

  const canonicalPayload = JSON.stringify({
    version: 1,
    employerAgentRef: employer.agentRef.trim(),
    policy: {
      expectedAsset: policy.expectedAsset,
      requiredStatement: policy.requiredStatement,
      maxPerRecipientAtomic: caps.perRecipient.toString(),
      maxBatchTotalAtomic: caps.batch.toString(),
      currentTimestamp: policy.currentTimestamp,
      requireEmploymentCredential: policy.requireEmploymentCredential
    },
    validatedGrants: validated,
    transfers,
    totalAmountAtomic: total.toString()
  });
  const planHash = createHash("sha256").update(canonicalPayload).digest("hex");

  return {
    batchId: `payroll_${planHash}`,
    planHash,
    employerAgentRef: employer.agentRef.trim(),
    totalAmountAtomic: total.toString(),
    asset: policy.expectedAsset,
    transfers,
    verificationReceipts
  };
}
export * from "./payouts.js";
