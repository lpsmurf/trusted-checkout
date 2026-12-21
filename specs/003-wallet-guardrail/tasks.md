# Tasks: Wallet Guardrail & Multi-Wallet Support (v3)

**Input**: Design documents from `/specs/003-wallet-guardrail/`
**Prerequisites**: [spec.md](./spec.md), [plan.md](./plan.md)

---

## Phase 0 (P0): Constitution, Shared Contracts & Signed Mandates

- [x] **T001** Amend `.specify/memory/constitution.md` (`1.1.0 → 1.2.0`): broaden Principle I from Concordium testnet to "Testnet / Devnet Only, Real Rails" (Concordium testnet + Solana devnet), preserving Principles II–IX unchanged.
- [x] **T002** Extend `packages/shared/src/commerce.ts`:
  - Add `ChainId = "concordium" | "solana"`.
  - Widen `Mandate.principalVerification.method` to `"concordium-id-zk" | "solana-attestation" | "none"`.
  - Add optional `chain?: ChainId` and `signature?: MandateSignature` to `Mandate`.
  - Add `ChainAnchor` interface (`mode`, `anchor(chainHead, now)`).
- [x] **T003** Update `packages/mandates/src/index.ts` and tests:
  - Ensure `mandateHash(m)` excludes `m.signature` so signing does not alter the canonical hash.
  - Validate `chain`, widened `principalVerification.method`, and `signature` fields in `validateMandate()`.
  - Add `verifyMandateSignature(mandate)` (Ed25519) and `signMandateRevocation` / `verifyMandateRevocation` helpers.
  - Confirm all existing v2 Concordium mandates and tests pass unchanged.
- [x] **T004** Update `packages/policy-engine/src/index.ts` and tests:
  - When `mandate.signature` is present, verify it before returning `ALLOWED`; tampered signature returns `MANDATE_INVALID`.

---

## Phase 1 (P1): Embeddable Wallet Guardrail SDK & Solana Actions / Blinks

- [x] **T101** Scaffold `packages/wallet-sdk` (ESM, browser- and extension-safe, zero Node-only imports):
  - Implement `evaluateAgentCheckout(req)` wrapping `policy-engine`, `trust-router` verification checks, and `createChallenge()`, returning `GuardrailResult` (`ALLOW | ESCALATE | BLOCK`, `code`, `seller`, `budget`, optional `escalation`).
  - Fail closed on verifier errors or invalid mandate signatures.
- [x] **T102** Add browser-safe `verifyPassport(passport, opts)` in `packages/wallet-sdk`:
  - Recomputes the SHA-256 hash chain in the browser (`WebCrypto`).
  - Optionally checks the on-chain anchor (`TC1:<head>`) against Solana devnet RPC (Memo) or Concordium node.
- [x] **T103** Scaffold `packages/wallet-solana` and implement `src/actions-blink.ts`:
  - Solana Actions v2 `GET /api/actions/approve/:approvalId` returning seller verification badge, exact USDC price, remaining budget, expiry, and Approve/Reject actions.
  - `POST /api/actions/approve/:approvalId` enforcing `account === mandate.principalRef` (403 on mismatch) and `now < quote.expiresAt` (`QUOTE_EXPIRED`), building a fee-sponsored Memo approval transaction (`TC1-APPROVE:<challengeHash>`).
- [x] **T104** Write unit and contract tests for `packages/wallet-sdk` and `actions-blink.ts` covering all 4 demo scenarios (happy, unverified, quote-drift, over-budget) plus escalation approve/reject/wrong-wallet/expired.

---

## Phase 2 (P2): Solana Devnet Rails & Pluggable Principal Identity

- [x] **T201** Implement `packages/wallet-solana/src/wallet-standard.ts`:
  - Discover and connect Phantom, Solflare, and any Wallet Standard wallet via `@wallet-standard/app`.
  - Implement `signMandate(wallet, mandate)` and `signRevocation(wallet, mandateId)` using `solana:signMessage`.
  - Add optional `packages/wallet-solana/src/delegate.ts` helper for SPL Token `approve` delegate capped to `mandate.totalBudget`. *(Wallet Standard connector + signing landed; SPL Token delegate helper tracked in M2)*
- [x] **T202** Implement pluggable `PrincipalVerifier` in `packages/identity`:
  - `src/solana-attestation.ts`: `SolanaAttestationVerifier` (SAS `22zoJMtdu4tQc2PzL74ZUT7FrwgB1Udec8DdW4yw4BdG` RPC lookup; stores only attestation hash, statement, expiry; `REAL` + `SIMULATED` modes) and `verifyCrossChainBinding` for Concordium ID -> Solana pubkey grants.
- [x] **T203** Implement `@x402/svm` settlement adapter (`packages/settlement/src/solana-x402.ts`):
  - `SolanaX402Settlement` implementing `SettlementAdapter`, verifying exact network, `payTo`, integer `amount`, and finality read-back. *(Express paywall mount in `store-api` tracked in T301)*
- [x] **T204** Implement `packages/settlement/src/solana-anchor.ts`:
  - `SolanaMemoAnchor` & `SimulatedSolanaMemoAnchor` implementing `ChainAnchor`: writes `TC1:<chainHead>` via SPL Memo Program (`MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr`), retries transient RPC errors, verifies finalized Memo logs, returns Solana Explorer devnet URL.

---

## Phase 3 (P3): Store API, CLI Demo & Interactive Phantom / Solflare UI

- [ ] **T301** Update `packages/spend-log` and `apps/store-api/src/app.ts`:
  - Add backwards-compatible `chain` and `principalMethod` columns to grants and orders.
  - Enforce Principle III (Gate Before Price) for both Concordium and Solana buyers (accepting either `concordium-id-zk` or `solana-attestation` grants bound to the paying wallet).
  - Mount `@x402/svm` paywall for Solana orders and `/api/actions/approve/:approvalId` for Blinks escalations.
- [ ] **T302** Add Solana demo scenarios in `apps/demo` (`npm run demo:solana`):
  - Offline default (`SETTLEMENT_MODE=simulated ANCHOR_MODE=simulated`) runs all scenarios (happy, unverified, quote-drift, over-budget, escalated Blink approval).
  - Real devnet mode (`CHAIN=solana SETTLEMENT_MODE=real ANCHOR_MODE=real`) executes live devnet USDC x402 payment + Memo anchor read-back.
- [ ] **T303** Build interactive Phantom / Solflare demo page in `apps/site` (or `apps/dashboard`):
  - Connect Phantom or Solflare via Wallet Standard.
  - Issue & revoke a signed spending mandate.
  - Simulate/run an agent checkout and preview the **Wallet Guardrail Card** (`ALLOW` / `ESCALATE` / `BLOCK`) and **Accountability Passport** verifier.
- [ ] **T304** Run full verification: `npm run build`, `npm run lint`, `npm test`, `npm run demo`, `npm run demo:solana`, and `npm run audit:verify`.
