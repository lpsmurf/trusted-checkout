# Verified Payroll extension

Verified Payroll is a **planning-only** extension for employer agents that prepare PLT payroll disbursements to Concordium accounts. The current implementation validates recipient grants and returns a deterministic preview. It does not broadcast transactions, transfer funds, or persist the request.

## Identity and grant flow

1. An employer payroll agent is registered and identified by a pseudonymous agent reference.
2. Each recipient controls a Concordium payout account and supplies a verifiable presentation for the statement required by the employer's payroll policy.
3. A verifier checks the presentation outside the planner and issues a short-lived grant containing only a pseudonymous `employeeRef`, payout account, amount/asset, satisfied statement, SHA-256 presentation hash, validity window, and optional employment credential reference.
4. `createPayrollPayoutPlan` validates those grants, policy caps, and Concordium account addresses. It sorts recipients by pseudonymous reference, emits explicit transfer instructions, totals atomic amounts with `bigint`, and hashes a canonical payload into the batch ID.
5. `POST /payroll/preview` exposes this logic with `previewOnly: true`. It never invokes the checkout paywall and does not write the submitted grants to the store database.

Concordium identity can prove account control and selected attributes through privacy-preserving statements. **Base Concordium identity does not prove that a person works for an employer.** If employment status is required, the policy must require `employmentCredentialRef`, which should refer to a separately verified, issuer-backed Web3 ID employment credential or to an explicit employer application grant. A reference alone is not credential verification; the upstream grant issuer is responsible for validation and revocation checks.

## Policy and validation

The planner requires:

- a registered employer payroll agent;
- nonempty, unique pseudonymous employee references;
- valid Concordium account addresses;
- positive base-10 integer atomic amounts with no signs, decimals, or leading zeroes;
- exact asset and statement matches;
- grants issued no later than the policy timestamp and expiring after it;
- a 64-character hexadecimal SHA-256 presentation hash;
- an employment credential reference when the policy requires one; and
- per-recipient and batch-total caps.

The policy timestamp is explicit, rather than read from the system clock, so identical validated inputs produce an identical plan hash. Recipient order does not affect the hash.

## Privacy and audit receipts

Do not put names, dates of birth, nationality, document data, job titles, salary metadata, or raw presentations in payroll grants. `employeeRef` must be an employer-local pseudonym. The preview returns only transfer instructions and verification receipts containing hashes, statements, validity times, and optional credential references.

A future executor should append a tamper-evident audit receipt after each attempted disbursement. A receipt can bind the deterministic plan hash to the employer agent, transfer result, transaction hash, proof hash, policy statement, and timestamp. Account addresses and transaction activity remain visible on chain, so the system must not claim full anonymity.

## Execution roadmap

A separate, explicitly authorized executor can consume an approved plan and submit sponsored Protocol-Level Token transfers on Concordium. It should revalidate grant expiry and credential status immediately before execution, enforce idempotency by plan hash, bind approvals to the exact canonical plan, use least-privilege signing infrastructure, and record transaction receipts. Sponsorship should let the employer or recipient avoid holding CCD for fees.

That executor is roadmap only. The preview endpoint cannot pay anyone.

## Why payroll is not x402

x402 is a request/response purchase flow: a client requests a resource, receives an HTTP 402 payment requirement, pays, and receives the resource. Payroll is the opposite direction: an authorized employer initiates a batch of push disbursements to recipients. There is no priced HTTP resource and recipients do not satisfy a paywall. The existing checkout x402 behavior is therefore intentionally separate and unchanged.
