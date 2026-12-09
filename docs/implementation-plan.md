# Implementation plan: 9 December 2026 (v2 build day)

Deadline: submission 23:59 UTC; our target 22:00 UTC. Task IDs refer to
`specs/002-mandated-checkout/tasks.md`.

## P0, offline end to end, by 19:00 UTC

- Shared contracts and canonical JSON (T100-T102).
- Packages in parallel: audit-passport chain, mandates, fulfillment, seller verifiers (T103-T106).
- Policy engine with one test per `PolicyCode`; trust router with drift and tie-break tests
  (T107-T110).
- Simulated settlement with challenge binding; passport; reputation (T111-T113).
- `apps/demo` scenarios happy, unverified, quote-drift, over-budget writing `run.json`; audit
  scripts; static dashboard (T114-T119).
- Exit: `pnpm test` green including the 43 v1 tests; `npm run demo` runs all scenarios offline
  (T120).

## P1, real testnet run, 19:00-21:00 UTC

- Implement `X402StoreSettlement` and the RegisterData anchor with read-back (T121-T122); Atlas
  adapter against the live store (T123); card/register/submission scripts (T124).
- Run on Luis's Mac mini, which holds the agent and anchor wallets. Keys stay there: no copying to
  cloud sessions, CI or the repo. Pull `main`, set `SETTLEMENT_MODE=real ANCHOR_MODE=real` and the
  env from `quickstart.md`, run `demo:happy`, then `audit:verify` (T125).
- Record only hashes that the scripts read back as finalized. If the real run fails, ship with
  SIMULATED labels and the v1 real tx links; do not claim a v2 real payment.
- Optional: register CheapSIM and DriftMobile on the testnet registry (T126).

## Submission, 21:00-22:00 UTC

- README v2 section with REAL/SIMULATED table and CCDExplorer links; `docs/SUBMISSION.md`;
  demo video <= 3 min (T127).
- `npm run submission:verify` passes; submit on Encode Club (T128).
- Buffer 22:00-23:59 UTC for fixes only.

## Risks

| Risk | Fallback |
|---|---|
| Store eligibility grant expired | Re-prove on the buyer page before the real run (RUNBOOK) |
| Testnet slow or facilitator down | Simulated settlement, keep v1 tx links as proof of the real path |
| Anchor tx fails | Simulated anchor label; passport still verifies locally |
| Parallel work conflicts | One package per person/agent; contracts frozen in `commerce.ts` after T100 |
