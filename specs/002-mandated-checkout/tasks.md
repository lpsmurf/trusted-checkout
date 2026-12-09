---
description: "Tasks for 002-mandated-checkout"
---

# Tasks: Mandated Checkout (v2)

**Input**: Design documents from `/specs/002-mandated-checkout/`

**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/

Format: `[ID] [P?] [Story] Description`. `[P]` = parallel-safe (different files, no unmet deps).
Stories: US1 happy path, US2 unverified, US3 quote drift, US4 limits, US5 passport, US6 dashboard,
US7 reputation. Priorities: **P0** offline end to end (due 19:00 UTC 9 Dec), **P1** real testnet
run and submission (due 22:00 UTC), **P2** roadmap only (not built in the hackathon).

## P0 Phase 1: Shared contracts

- [x] T100 v2 contracts in `packages/shared/src/commerce.ts` (Mandate, PolicyCode, Quote, SellerAgent, SellerVerifier, AuditSink, Passport, IntegrationMode, Clock)
- [x] T101 [P] Canonical JSON + sha256 helpers with tests in `packages/shared/src/canonical.ts`
- [x] T102 [P] Export commerce + canonical from `packages/shared/src/index.ts`

**Checkpoint**: packages compile against the shared contracts.

## P0 Phase 2: Foundations (block all stories)

- [x] T103 [P] [US5] `AuditChain` implementing `AuditSink`: append, verify, first-broken-index in `packages/audit-passport/src/index.ts` + tests
- [x] T104 [P] [US4] Mandate create/validate/hash/revoke/remaining-budget in `packages/mandates/src/index.ts` + tests (integer minor units, `MANDATE_INVALID` cases)
- [x] T105 [P] [US1] Purchase state machine with legal transitions only, audited, in `packages/fulfillment/src/index.ts` + tests
- [x] T106 [P] [US2] `FixtureSellerVerifier` (SIMULATED) and `HostedSellerVerifier` (REAL, check-badge) in `packages/registry/src/seller-verifier.ts` + tests with fetch stubbed

## P0 Phase 3: Policy and routing (US1-US4)

- [x] T107 [US4] `evaluate()` returning `PolicyDecision` for every `PolicyCode`, audited, `policyVersion` constant, in `packages/policy-engine/src/index.ts`
- [x] T108 [P] [US4] Policy tests: one per code incl. `HUMAN_APPROVAL_REQUIRED` escalate and `DUPLICATE_REQUEST` in `packages/policy-engine/tests/policy.test.ts`
- [x] T109 [US1] Router: quote all, verify, evaluate, sort (price, agentId), confirm, reroute, in `packages/trust-router/src/index.ts`
- [x] T110 [P] [US3] Router tests: drift 7 -> 11 rejected `QUOTE_INCREASED`, tie-break, no eligible -> `selected: null`, in `packages/trust-router/tests/router.test.ts`

## P0 Phase 4: Settlement and passport (US1, US5)

- [x] T111 [US1] Challenge binding (payTo, amount, asset, purchaseId, quote expiry, idempotency) + `SimulatedSettlement` (`txHash: null`) in `packages/settlement/src/index.ts` + tests
- [x] T112 [US5] Passport builder + simulated anchor in `packages/audit-passport/src/passport.ts`; validate output against `contracts/accountability-passport.schema.json` in tests
- [x] T113 [P] [US7] Pure `score(outcomes)` in `packages/reputation/src/index.ts` + determinism tests

## P0 Phase 5: Demo and dashboard

- [x] T114 [US1] Seller fixtures Atlas (8 CCD), CheapSIM (5, unverified), DriftMobile (7 -> 11) in `apps/demo/src/sellers.ts`
- [x] T115 [US1] Orchestrator wiring mandate -> router -> settlement -> fulfillment -> passport -> `run.json` in `apps/demo/src/orchestrator.ts`
- [x] T116 [US1-US4] Scenarios happy, unverified, quote-drift, over-budget + root scripts `demo`, `demo:*` in `apps/demo/src/scenarios.ts`, `package.json`
- [x] T117 [P] [US5] Scripts `audit:verify`, `audit:tamper-test`, `audit:anchor` in `scripts/audit-*.ts`
- [x] T118 [P] [US6] Static judge page reading `run.json` with REAL/SIMULATED per integration, explorer links only for verified hashes, in `apps/dashboard/index.html`
- [x] T119 [US1] Scenario integration tests (expected codes, final states, chain verifies) in `apps/demo/tests/scenarios.test.ts`
- [x] T120 `pnpm test` green incl. 43 v1 tests; commit

**Checkpoint (19:00 UTC)**: `npm run demo` and `pnpm test` pass offline from a clean clone.

## P1 Phase 6: Real testnet run (on the key-holding Mac mini)

- [x] T121 [US1] `X402StoreSettlement` (REAL): pay live store via v1 x402 client, read tx back, set `verifiedOnChain` in `packages/settlement/src/x402-store.ts` (code done; real run pending T125)
- [x] T122 [US5] Real anchor: RegisterData `TC1:<head>`, read back payload, in `packages/audit-passport/src/anchor.ts` (implemented in `packages/settlement/src/anchor.ts`; real run pending T125)
- [x] T123 [P] [US1] Atlas seller adapter wrapping `STORE_URL` catalogue + `HostedSellerVerifier` for `AGENT_BADGE`, in `apps/demo/src/sellers.ts` (Atlas = live store via X402StoreSettlement; HostedRegistryVerifier used with REGISTRY_MODE=real)
- [x] T124 [P] Scripts `card:verify`, `register:dry-run`, `submission:verify` in `scripts/`
- [ ] T125 Run `demo:happy` with `SETTLEMENT_MODE=real ANCHOR_MODE=real`; record payment and anchor hashes only after read-back
- [ ] T126 [P] Register CheapSIM and DriftMobile on the testnet registry so their verification is REAL (optional if time)
- [x] T127 [P] README v2 section, `docs/SUBMISSION.md`, demo video (<= 3 min) with real hashes and mode labels
- [ ] T128 Run `submission:verify`; submit by 22:00 UTC

## P2 Roadmap (not built in the hackathon)

- [ ] T150 [P] Escrow contract holding payment until delivery evidence; audited before mainnet
- [ ] T151 [P] Dispute flow on top of escrow (evidence hashes, arbiter role, timeouts)
- [ ] T152 [P] Natural-language mandates compiled to a `Mandate` and confirmed by the principal
- [ ] T153 [P] Credit lines: mandate budget backed by a pre-approved credit limit
- [ ] T154 [P] Delegation: sub-mandates from one agent to another, bounded by the parent
- [ ] T155 [P] Cross-chain settlement (x402 on other networks) behind the same settlement interface
- [ ] T156 [P] Global reputation shared across buyers from anchored outcomes
- [ ] T157 [P] Merchant SDK: seller card, quote/confirm endpoints, registry onboarding

## Dependencies

- T100-T102 before everything. T103-T106 parallel. T107 needs T103, T104, T106. T109 needs T107.
- T111 needs T105. T112 needs T103. T115 needs T109, T111, T112. T116-T119 need T115.
- P1 tasks need T120. T125 needs T121-T123. T128 last.
