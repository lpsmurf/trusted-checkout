import { describe, expect, it } from "vitest";
import {
  createPayrollPayoutPlan,
  PayrollValidationError,
  type PayrollPolicy,
  type VerifiedRecipientGrant
} from "../src/index.js";

const ACCOUNT_A = "3psD65ouCpQPFATLbgCbuthkV1d1TKwKVqkkb85XpJeaF35A2s";
const ACCOUNT_B = "4cPVgsgrmT5YQsL24eRRCvHRVn1ZVy6kbXc3xG7nq9gQVSdnea";
const NOW = 1_800_000_000_000;
const HASH_A = "a".repeat(64);
const HASH_B = "b".repeat(64);
const employer = { agentRef: "agent:concordium:employer-7", registered: true };
const policy: PayrollPolicy = {
  expectedAsset: "PLT-EUR",
  requiredStatement: "identity-account-control",
  maxPerRecipientAtomic: "500000",
  maxBatchTotalAtomic: "900000",
  currentTimestamp: NOW,
  requireEmploymentCredential: false
};
const grants: VerifiedRecipientGrant[] = [
  {
    employeeRef: "emp-b",
    payoutAccount: ACCOUNT_B,
    amountAtomic: "200000",
    asset: "PLT-EUR",
    identityPresentationHash: HASH_B,
    statement: "identity-account-control",
    issuedAt: NOW - 10_000,
    expiresAt: NOW + 100_000
  },
  {
    employeeRef: "emp-a",
    payoutAccount: ACCOUNT_A,
    amountAtomic: "300000",
    asset: "PLT-EUR",
    identityPresentationHash: HASH_A,
    statement: "identity-account-control",
    issuedAt: NOW - 20_000,
    expiresAt: NOW + 100_000,
    employmentCredentialRef: "web3id:employment:issuer:42"
  }
];

function errorCode(fn: () => unknown) {
  try { fn(); } catch (error) {
    expect(error).toBeInstanceOf(PayrollValidationError);
    return (error as PayrollValidationError).code;
  }
  throw new Error("expected planner to reject");
}

function changed(index: number, patch: Partial<VerifiedRecipientGrant>) {
  return grants.map((grant, i) => i === index ? { ...grant, ...patch } : { ...grant });
}

describe("createPayrollPayoutPlan", () => {
  it("creates a canonical plan with explicit transfers and proof-only receipts", () => {
    const plan = createPayrollPayoutPlan(employer, grants, policy);
    expect(plan.totalAmountAtomic).toBe("500000");
    expect(plan.asset).toBe("PLT-EUR");
    expect(plan.batchId).toBe(`payroll_${plan.planHash}`);
    expect(plan.planHash).toMatch(/^[0-9a-f]{64}$/);
    expect(plan.transfers.map((t) => t.employeeRef)).toEqual(["emp-a", "emp-b"]);
    expect(plan.transfers[0]).toEqual({ employeeRef: "emp-a", to: ACCOUNT_A, amountAtomic: "300000", asset: "PLT-EUR" });
    expect(JSON.stringify(plan)).not.toMatch(/name|nationality|dateOfBirth/i);
  });

  it("produces the same ID regardless of recipient input order", () => {
    const first = createPayrollPayoutPlan(employer, grants, policy);
    const reversed = createPayrollPayoutPlan(employer, [...grants].reverse(), policy);
    expect(reversed.planHash).toBe(first.planHash);
    expect(reversed.batchId).toBe(first.batchId);
  });

  it("rejects duplicate employee refs", () => {
    expect(errorCode(() => createPayrollPayoutPlan(employer, changed(1, { employeeRef: "emp-b" }), policy))).toBe("duplicate_employee_ref");
  });

  it("rejects expired grants", () => {
    expect(errorCode(() => createPayrollPayoutPlan(employer, changed(0, { expiresAt: NOW }), policy))).toBe("grant_expired");
  });

  it("rejects grants issued in the future", () => {
    expect(errorCode(() => createPayrollPayoutPlan(employer, changed(0, { issuedAt: NOW + 1 }), policy))).toBe("grant_not_yet_valid");
  });

  it.each(["0", "-1", "1.5", "01", "", " 1"])("rejects invalid amount %j", (amountAtomic) => {
    expect(errorCode(() => createPayrollPayoutPlan(employer, changed(0, { amountAtomic }), policy))).toBe("invalid_amount");
  });

  it("rejects an invalid Concordium account", () => {
    expect(errorCode(() => createPayrollPayoutPlan(employer, changed(0, { payoutAccount: "not-an-account" }), policy))).toBe("invalid_payout_account");
  });

  it("rejects an asset mismatch", () => {
    expect(errorCode(() => createPayrollPayoutPlan(employer, changed(0, { asset: "CCD" }), policy))).toBe("asset_mismatch");
  });

  it.each(["", "xyz", "a".repeat(63), "g".repeat(64)])("rejects missing or invalid proof hash %j", (identityPresentationHash) => {
    expect(errorCode(() => createPayrollPayoutPlan(employer, changed(0, { identityPresentationHash }), policy))).toBe("invalid_proof_hash");
  });

  it("rejects a statement mismatch", () => {
    expect(errorCode(() => createPayrollPayoutPlan(employer, changed(0, { statement: "age>=18" }), policy))).toBe("statement_mismatch");
  });

  it("requires an issuer credential reference when policy enables it", () => {
    expect(errorCode(() => createPayrollPayoutPlan(employer, grants, { ...policy, requireEmploymentCredential: true }))).toBe("employment_credential_required");
  });

  it("rejects a recipient over the per-recipient cap", () => {
    expect(errorCode(() => createPayrollPayoutPlan(employer, changed(0, { amountAtomic: "500001" }), policy))).toBe("recipient_cap_exceeded");
  });

  it("rejects a total over the batch cap", () => {
    const lowBatch = { ...policy, maxBatchTotalAtomic: "499999" };
    expect(errorCode(() => createPayrollPayoutPlan(employer, grants, lowBatch))).toBe("batch_cap_exceeded");
  });

  it("requires a registered employer agent", () => {
    expect(errorCode(() => createPayrollPayoutPlan({ ...employer, registered: false }, grants, policy))).toBe("employer_not_registered");
  });
});
