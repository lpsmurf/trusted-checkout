# Implementation Plan: Mandated Checkout (v2)

**Branch**: `002-mandated-checkout` | **Date**: 2026-12-09 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/002-mandated-checkout/spec.md`

## Summary

Add a buyer-side authorization layer on top of the live v1 store. A verified principal's mandate
bounds what the buyer agent may spend. A trust router gathers quotes from registered seller agents,
verifies them against the Concordium Agent Registry, runs every candidate through a policy engine,
re-confirms the chosen quote, and settles over x402 (real against the live store, simulated
otherwise). A fulfillment state machine tracks the purchase; every decision and transition goes
into a hash-chained audit log whose head is anchored on testnet with a RegisterData transaction.
The output is an Accountability Passport plus a `run.json` for a static judge dashboard.

## Technical Context

**Language/Version**: TypeScript 5, Node.js 22, ESM

**Primary Dependencies**: v1 stack (`@x402/concordium`, `@concordium/web-sdk`, Express store,
Mastra agent). v2 packages have no new runtime dependencies beyond `node:crypto`.

**Storage**: run artifacts as JSON files (`run.json`, passport, event list) written by `apps/demo`;
v1 store keeps libSQL/SQLite.

**Testing**: Vitest per package; injected `Clock` for determinism; `audit:tamper-test` script.

**Target Platform**: Node CLI (demo, scripts); static HTML dashboard; v1 store on Vercel.

**Project Type**: pnpm monorepo (libraries + CLI demo + static page).

**Performance Goals**: offline scenarios < 60 s total; real run bounded by testnet finality.

**Constraints**: testnet only; integer minor units; no identity attributes in any v2 artifact;
keys only on the real-run machine; deadline 2026-12-09 23:59 UTC.

**Scale/Scope**: 1 buyer agent, 3 seller agents, 4 scenarios.

## Constitution Check

| Principle | Gate | Status |
|---|---|---|
| I. Testnet only, real rails | Atlas settlement and anchor hit testnet in real mode; local sellers labelled SIMULATED | PASS (with VIII) |
| II. No personal data at rest | Mandate holds `principalRef` + proof hash; events/passport carry no attributes | PASS |
| III. Gate before price | Unchanged in store: Atlas (v1 store) still gates badge + grant before 402. Buyer-side quotes from fixtures are not store prices | PASS |
| IV. Every sale leaves a record | v1 spend log kept; v2 adds audit chain for every decision | PASS |
| V. Users never touch gas | Atlas payment uses v1 sponsored x402. Anchor RegisterData is paid by the operator's anchor wallet, not the user | PASS |
| VI. Thin slice first | P0 = offline end-to-end with all scenarios; real run P1 | PASS |
| VII. Mandate is authority | Policy engine evaluates every candidate against the mandate; re-check before settlement | PASS |
| VIII. Honest integrations | `IntegrationMode` on verification, settlement, anchor, principal proof; read-back before `verifiedOnChain` | PASS |
| IX. Tamper-evident accountability | `audit-passport` hash chain, tamper test, head anchored | PASS |

## Project Structure

### Documentation (this feature)

```text
specs/002-mandated-checkout/
├── spec.md
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/
│   ├── accountability-passport.schema.json
│   └── run.schema.md
└── tasks.md
```

### Source Code (repository root)

```text
packages/
├── shared/          # commerce.ts (v2 contracts), canonical.ts (canonical JSON, sha256)
├── mandates/        # create/validate/hash/revoke mandates, remaining budget
├── policy-engine/   # evaluate(mandate, quote, verification, ctx) -> PolicyDecision; audits each
├── trust-router/    # quote all sellers, verify, evaluate, confirm, reroute, deterministic pick
├── settlement/      # challenge binding + idempotency; X402StoreSettlement (REAL), SimulatedSettlement
├── fulfillment/     # PurchaseState machine; legal transitions only; audited
├── audit-passport/  # AuditChain (AuditSink), verify, tamper detection, passport builder, anchor
├── reputation/      # pure score over ReputationOutcome[]
├── registry/        # v1 badge/card code + HostedSellerVerifier (REAL), FixtureSellerVerifier (SIMULATED)
├── identity/        # v1 Concordium ID proof (principal verification)
├── payments/        # v1 x402 config used by the store and by X402StoreSettlement
└── spend-log/       # v1 store spend log
apps/
├── store-api/       # v1 live store = Atlas eSIM seller
├── agent/           # v1 Mastra buyer agent
├── demo/            # orchestrator + scenarios (happy, unverified, quote-drift, over-budget) -> run.json
└── dashboard/       # static judge page reading run.json
scripts/             # v1 register-agent, demo, mock-demo; v2 audit/anchor/card/submission scripts
```

**Structure Decision**: one package per responsibility so policy, routing, settlement and audit can
be tested in isolation with injected clocks and fakes. Interfaces (`SellerVerifier`, `SellerAgent`,
`AuditSink`) live in `packages/shared/src/commerce.ts` so the REAL/SIMULATED implementations are
swappable by env (`SETTLEMENT_MODE`, `ANCHOR_MODE`).

## Request flow

1. Demo loads mandate (validated, hashed) and `PurchaseRequest` (`purchaseId`, `idempotencyKey`).
2. Router asks each `SellerAgent.quote()`; verifier returns `SellerVerification` per seller.
3. Policy engine evaluates each quote; decision appended to audit chain.
4. Router sorts eligible candidates (price, `agentId`), calls `confirm()` on the first; drift or
   expiry -> reject and try the next.
5. Fulfillment `requested -> approved -> payment_pending`; settlement builds the bound challenge,
   pays, reads back; `paid` or `payment_failed`.
6. Delivery evidence hashed; `delivered -> completed`.
7. Passport built from chain; head anchored (`TC1:<head>`); `run.json` written.

## Phases

- **P0 (offline, by 19:00 UTC)**: mandates, policy-engine, trust-router, settlement (simulated +
  binding), fulfillment, audit-passport (chain, verify, passport, simulated anchor), reputation,
  fixture verifier, demo scenarios, dashboard, tests.
- **P1 (real testnet run)**: hosted verifier for Atlas, `X402StoreSettlement` against the live
  store, real RegisterData anchor with read-back, run on the key-holding Mac mini; optional
  registration of CheapSIM/DriftMobile on the real registry.
- **P2 (roadmap only)**: see tasks.md.

## Complexity Tracking

| Violation | Why Needed | Simpler Alternative Rejected Because |
|---|---|---|
| Two of three sellers are local fixtures (I) | Need an unverified and a drifting seller on demand, deterministically | Registering misbehaving sellers on the real registry takes time; queued as P1 and labelled SIMULATED meanwhile |
| Anchor tx not sponsored (V) | RegisterData is an operator action, not a user payment | Users still never pay gas; operator wallet funded from faucet |
