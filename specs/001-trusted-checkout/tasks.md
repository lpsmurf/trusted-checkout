# Tasks: Trusted Checkout

**Input**: Design documents from `/specs/001-trusted-checkout/`
**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/openapi.yaml

Format: `[ID] [P?] [Story] Description` — `[P]` = can run in parallel (different files, no deps).
Phases map to the sprint milestones (all times UTC, 8–9 Dec 2026). Each phase ends with a commit on `main`.

## Phase 1: Setup — M0 (23:00–01:00)

- [x] T001 Create pnpm workspace (`pnpm-workspace.yaml`, root `package.json`, `tsconfig.base.json`)
- [x] T002 [P] Add `.env.example` with every key from plan.md Technical Context
- [x] T003 [P] Scaffold `apps/store-api` (Express + Vitest), `apps/agent` (Mastra), `apps/buyer-web` (Next.js) — buyer-web scaffold pending in T023
- [x] T004 [P] Scaffold `packages/{identity,registry,payments,spend-log,shared}` with `src/index.ts`
- [ ] T005 Manual: testnet wallet, faucet CCD, testnet identity, testnet PLT balance (owner + agent accounts)
- [ ] T006 Ask Concordium Discord for testnet facilitator URL and CIS-8004 testnet index (research R1, R3)

## Phase 2: Foundational (blocks all stories)

- [x] T007 Implement config loader + shared types (Product, AgentRef, Grant, Order, SpendLogEntry) in `packages/shared`
- [x] T008 Implement SQLite schema + migrations from data-model.md in `packages/spend-log`
- [x] T009 [P] Seed mock catalogue (gift card, top-up, eSIM; ~10 products) in `packages/shared/src/catalog.ts`
- [x] T010 [P] `GET /catalog` in `apps/store-api/src/routes/catalog.ts` + contract test

## Phase 3: US5 Agent registration — M1 (01:00–05:00) 🎯

- [x] T011 [US5] Agent Card builder (ERC-8004 format + badge extension) in `packages/registry/src/card.ts`
- [x] T012 [US5] `scripts/register-agent.ts` (code done; run pending testnet keys): build card → host (served by store-api) → register via MCP `build_register` → sign/submit → `build_set_agent_uri`
- [x] T013 [US5] Badge parse + resolve (`agent_of`, status, card hash) in `packages/registry/src/badge.ts` with unit tests
- [ ] T014 [US5] Verify with hosted badge-check endpoint; save CCDExplorer link to README

## Phase 4: US1 Pay over x402 — M2 (05:00–10:00) 🎯

- [x] T015 [US1] x402 Concordium server config (scheme `exact`, PLT asset, facilitator URL) in `packages/payments/src/server.ts`
- [x] T016 [US1] Fallback sponsor/facilitator service from `@x402/concordium` + sponsor key in `packages/payments/src/facilitator.ts` (only if no public facilitator)
- [x] T017 [US1] `POST /orders` handler: stock check → 402 → verify/settle → fulfil `TESTNET-` code → tx hash linked on settle, in `apps/store-api/src/app.ts`
- [x] T018 [US1] Mastra agent with tools `listCatalog`, `placeOrder` (x402 client fetch) + MCP client to Agent Registry in `apps/agent/src`
- [x] T019 [US1] `scripts/demo.ts` written (testnet run pending keys); confirm tx on CCDExplorer and agent CCD balance unchanged

## Phase 5: US2 + US3 Identity gate — M3 (10:00–14:00)

- [x] T020 [US2] Proof statement builder (age >= 18, nationality ∉ SANCTIONS_V1) in `packages/identity/src/statement.ts`
- [x] T021 [US2] Presentation verifier (challenge, statement, validity) in `packages/identity/src/verify.ts` with tests
- [x] T022 [US2] `GET /grants/challenge` + `POST /grants` storing hashes only in `apps/store-api/src/routes/grants.ts`
- [x] T023 [US2] Buyer web: connect wallet (WalletConnect), request proof, post presentation (static page `apps/store-api/public/index.html`, served by the store; Next.js dropped for speed)
- [x] T024 [US3] `badgeGate` + `eligibilityGate` middleware before x402 on `/orders`, all reason codes, contract tests per refusal
- [x] T025 [US3] Test that DB contains no identity attributes (SC-003)

## Phase 6: US4 Spend log + cap — M3 (cont.)

- [x] T026 [US4] Append log row in every order branch; `GET /agents/:badge/spend`
- [x] T027 [US4] `spendCap` middleware (daily cap from env) + test
- [x] T028 [P] [US4] Spend log view (same static page)

## Phase 7: Ship — M4 (14:00–17:00)

- [ ] T029 Deploy store-api and buyer-web to Vercel; hosted DB (libSQL) for the log
- [ ] T030 [P] README: what, how, Concordium components, architecture diagram, CCDExplorer links, video link
- [ ] T031 [P] `docs/path-to-production.md`: mainnet registry `<10082,0>`, real PLT stablecoin, live HFSP store adapter, sanctions data source, legal review
- [ ] T032 Make repo public; check every link logged out

## Phase 8: Demo + submit — M5 (17:00–20:00)

- [ ] T033 Record demo video (≤ 3 min) following `docs/demo-script.md`, plus 15 s refusal clip
- [ ] T034 Submit on Encode project page by 20:00 UTC (description, repo, video, CCDExplorer link, path to production)

## Dependencies

- Phase 1 → Phase 2 → Phase 3 (US5) → Phase 4 (US1) → Phase 5/6 → Phase 7 → Phase 8.
- US1 can be demoed with a seeded grant if Phase 5 slips (cut line: 16:00 UTC).
- Cut order if late: T028 → T023 (use CLI proof) → T016 polish → T025.
