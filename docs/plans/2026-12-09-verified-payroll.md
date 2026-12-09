# Verified Payroll Implementation Plan

> **For Hermes:** Implement this plan task-by-task and verify the complete workspace before committing.

**Goal:** Add a preview-only payroll planner that deterministically validates privacy-preserving Concordium recipient grants and emits transfer instructions without moving funds.

**Architecture:** A new `@trusted-checkout/payroll` workspace package owns all typed, pure validation and canonical hashing logic. The store API exposes a thin `POST /payroll/preview` adapter; it neither persists requests nor invokes payment or chain services. Existing checkout and x402 routes remain unchanged.

**Tech Stack:** TypeScript, `@concordium/web-sdk`, Node SHA-256, Express, Vitest, Supertest, pnpm workspaces.

---

### Task 1: Build and test the pure payroll planner

**Files:**
- Create: `packages/payroll/package.json`
- Create: `packages/payroll/tsconfig.json`
- Create: `packages/payroll/src/index.ts`
- Create: `packages/payroll/tests/planner.test.ts`

**Steps:**
1. Define registered-employer, recipient-grant, policy, transfer, and plan types plus a typed validation error.
2. Add tests for a valid deterministic plan and every required rejection case.
3. Validate employer registration, employee references, Concordium addresses, atomic amounts, asset/statement/proof/timestamps/credential requirements, and caps.
4. Canonicalize recipients by pseudonymous reference, generate explicit transfer instructions, total with `bigint`, and SHA-256 the canonical payload.
5. Run `pnpm --filter @trusted-checkout/payroll test` and `pnpm --filter @trusted-checkout/payroll build`.

### Task 2: Add the preview-only API route and tests

**Files:**
- Modify: `apps/store-api/package.json`
- Modify: `apps/store-api/src/app.ts`
- Create: `apps/store-api/tests/payroll.test.ts`

**Steps:**
1. Add the payroll workspace dependency.
2. Add `POST /payroll/preview`, returning `previewOnly: true` and a plan on valid input, or a structured 400 validation response.
3. Test success, validation failure, no payment/broadcast behavior, and no store persistence.
4. Run store API tests and build.

### Task 3: Document scope and roadmap

**Files:**
- Create: `docs/payroll.md`
- Modify: `README.md`
- Modify: `pnpm-lock.yaml`

**Steps:**
1. Explain the identity presentation/grant flow, optional issuer-backed Web3 ID employment credential, privacy boundary, audit receipts, and sponsored PLT executor roadmap.
2. State clearly that base Concordium identity does not prove employment, preview does not pay, and payroll is a push/disbursement flow rather than x402.
3. Install workspace dependencies to update the lockfile.

### Task 4: Verify and commit

**Steps:**
1. Review the diff for security, privacy, checkout regressions, and accidental persistence or transfer behavior.
2. Run `pnpm test` and `pnpm build`.
3. Commit all changes as `feat: add Concordium-verified payroll planning` and report the commit SHA and actual verification results.
