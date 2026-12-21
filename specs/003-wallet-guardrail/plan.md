# Implementation Plan: Wallet Guardrail & Multi-Wallet Support (v3)

**Branch**: `003-wallet-guardrail` | **Date**: 2026-12-18 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/003-wallet-guardrail/spec.md`

---

## Summary

Extend Trusted Checkout's chain-agnostic v2 core (`mandates`, `policy-engine`, `trust-router`, `fulfillment`, `audit-passport`, `reputation`) to support **Phantom, Solflare, and any Wallet Standard Solana wallet** in two complementary ways:

1. **Embeddable Wallet Guardrail SDK (`@trusted-checkout/wallet-sdk`)**: A drop-in TypeScript library wallets can call before signing agent transactions—evaluating signed mandates, seller verification, quote drift, and remaining budget—plus a Passport verifier for wallet Activity tabs.
2. **Multi-Wallet Trusted Checkout (`packages/wallet-solana` + `packages/settlement` + `apps/store-api`)**: End-to-end Solana devnet support using Wallet Standard for mandate signing/revocation, **Solana Actions / Blinks** for `HUMAN_APPROVAL_REQUIRED` one-tap escalations, `@x402/svm` for gasless (fee-payer sponsored) USDC settlement, **Solana Memo Program** (`TC1:<head>`) for audit-chain anchoring, and a pluggable `PrincipalVerifier` supporting both **Solana-native attestations** (SAS / Civic / zkPass) and **cross-chain Concordium ID** grants bound to a Solana pubkey.

---

## Technical Context

**Language/Version**: TypeScript 5, Node.js 22, ESM (`pnpm` workspaces)

**Primary Dependencies**:
- Existing v1/v2 stack (unchanged for Concordium testnet rail)
- Solana / Wallet rail:
  - `@solana/kit` (or `@solana/web3.js` v2 / `@solana/spl-token` depending on `@x402/svm` peer compatibility—verify in P0)
  - `@wallet-standard/app` + `@wallet-standard/features` (native discovery for Phantom, Solflare, Backpack, etc., without wallet-specific hacks)
  - `@x402/svm` (x402 Solana exact scheme + sponsored fee-payer facilitator)
  - `@solana/actions` (Solana Actions / Blinks spec for one-tap human approval)
  - `@noble/ed25519` (or Node `node:crypto` Ed25519 verification for signed mandates & revocations)

**Storage**:
- Run artifacts (`run.json`, `passport.json`, `events.jsonl`) unchanged.
- `packages/spend-log` extended with nullable `chain` (`"concordium" | "solana"`) and `principalMethod` columns on grants and orders (backwards-compatible migration).

**Testing**: Vitest per package with injected clocks, mock Wallet Standard provider, and offline `SIMULATED` adapters; real devnet smoke script gated behind explicit env flags.

**Target Platform**:
- Browser/Extension SDK (`@trusted-checkout/wallet-sdk`, zero Node-only imports in browser bundle)
- Node 22 CLI / Store API / Blinks server (`apps/store-api`, `apps/demo`)
- Static dashboard + wallet-connect mandate page (`apps/dashboard`, `apps/site`)

---

## Constitution Check

| Principle | Gate | Status & Notes |
|---|---|---|
| **I. Testnet/Devnet Only, Real Rails** | Real mode hits Concordium testnet or Solana devnet; offline runs labelled `SIMULATED` | **AMENDMENT NEEDED (MINOR: 1.1.0 → 1.2.0)** — broaden Principle I from "Concordium testnet" to "Testnet/Devnet only (Concordium testnet, Solana devnet)" |
| **II. No Personal Data at Rest** | Only proof/attestation hashes, statement strings, policy digest, pubkey/badge refs, and expiries are stored | PASS |
| **III. Gate Before Price** | Store still gates badge + unexpired eligibility grant before returning any price or HTTP 402 on both Concordium and Solana | PASS |
| **IV. Every Sale Leaves a Record** | Append-only spend log + v2 hash-chained audit log record every allowed, escalated, and refused attempt | PASS |
| **V. Users Never Touch Gas** | `@x402/svm` uses store/facilitator as Solana fee-payer; Memo anchor is paid by operator anchor wallet | PASS |
| **VI. Thin Vertical Slice First** | P0 delivers offline end-to-end (signed mandate -> SDK guardrail -> Blink payload -> simulated SVM settlement -> Memo anchor format) before live devnet keys | PASS |
| **VII. Authority Is a Mandate, Not an Identity** | Mandates are cryptographically signed by Phantom/Solflare (`signMessage`), verified before every policy check, and revocable | PASS |
| **VIII. Honest Integrations** | Every Solana attestation, `@x402/svm` settlement, and Memo anchor reports `mode: "REAL" \| "SIMULATED"` and sets `verifiedOnChain: true` only after RPC finality read-back | PASS |
| **IX. Tamper-Evident Accountability** | Same canonical JSON SHA-256 chain; only `TC1:<head>` goes into the Solana Memo transaction | PASS |

### Complexity Tracking
- **Constitution Amendment (`1.1.0 → 1.2.0`)**: Principle I is updated to permit Solana devnet alongside Concordium testnet so multi-wallet support can be verified on Solana Explorer devnet with the same real-rails discipline as CCDExplorer.

---

## Architecture Overview

```text
  Owner Wallet (Phantom / Solflare via Wallet Standard)
      |-- 1. Proves eligibility (Solana Attestation OR Cross-Chain Concordium ID -> bound to pubkey)
      |-- 2. Signs canonical Mandate (Ed25519 signMessage) & optional SPL Token delegate cap
      |-- 3. Approves escalations (Solana Action / Blink) & inspects Passports in Activity
      v
  +----------------------- Embeddable Wallet Guardrail SDK (@trusted-checkout/wallet-sdk) -----------------------+
  |  evaluateAgentCheckout(req) -> { verdict: ALLOW|ESCALATE|BLOCK, code, sellerBadge, budgetAfter, uiCard }    |
  |  verifyPassport(passport, rpc) -> checks SHA-256 hash chain + reads TC1:<head> from Solana Memo / Concordium |
  +------------------------------------------------------|-------------------------------------------------------+
                                                         v
  +----------------------- Core v2 Engine (UNCHANGED, chain-agnostic) -------------------------------------------+
  |  mandates (Ed25519 sig check) -> policy-engine -> trust-router -> fulfillment -> audit-passport -> reputation |
  +------------------------------------------------------|-------------------------------------------------------+
                                                         |
                +----------------------------------------+----------------------------------------+
                | Concordium Rail (existing)             | Solana Rail (new)                      |
                v                                        v                                        v
      packages/identity (Concordium ID)        packages/wallet-solana                  packages/settlement
      packages/payments (@x402/concordium)     - Wallet Standard (Phantom/Solflare)    - SolanaX402Settlement (@x402/svm)
      packages/settlement (RegisterData)       - SolanaAttestationVerifier             - SolanaMemoAnchor (TC1:<head>)
                                               - CrossChainConcordiumGrantVerifier     - SimulatedSettlement (shared)
                                               - Solana Actions / Blinks handler
```

---

## Project Structure Changes

### Documentation (this feature)
```text
specs/003-wallet-guardrail/
├── spec.md
├── plan.md
└── tasks.md
```

### Source Code Additions & Edits
```text
packages/
├── shared/
│   └── src/commerce.ts           # Add chain?, mandate signature?, widen principalVerification.method, ChainAnchor interface
├── mandates/
│   └── src/index.ts              # Validate new fields, verifyMandateSignature() (Ed25519), signed revocation helper
├── identity/
│   └── src/
│       ├── index.ts              # Keep ConcordiumPresentationVerifier intact
│       ├── principal.ts          # Pluggable PrincipalVerifier interface (concordium-id-zk | solana-attestation)
│       ├── solana-attestation.ts # Solana Attestation Service / Civic / zkPass verifier (REAL + SIMULATED)
│       └── cross-chain-grant.ts  # Bind Concordium ID proof to a Solana pubkey via single-use signed challenge
├── wallet-solana/                # NEW: Solana wallet & Blink primitives
│   └── src/
│       ├── wallet-standard.ts    # Phantom / Solflare discovery, connect, signMandate, signRevocation
│       ├── actions-blink.ts      # Solana Actions v2 GET/POST handler for HUMAN_APPROVAL_REQUIRED escalations
│       └── delegate.ts           # Optional SPL Token delegate helper capped to mandate.totalBudget
├── wallet-sdk/                   # NEW: Browser/Extension-safe embeddable SDK for wallet partners
│   └── src/
│       ├── guardrail.ts          # evaluateAgentCheckout() -> deterministic verdict + wallet UI card payload
│       ├── passport-verifier.ts  # Browser-safe hash-chain + on-chain Memo/RegisterData verification
│       └── index.ts
├── payments/
│   └── src/
│       ├── index.ts              # Existing Concordium x402 paywall
│       └── solana-x402.ts        # @x402/svm paywall + fee-payer sponsored facilitator
└── settlement/
    └── src/
        ├── anchor.ts             # Extract ChainAnchor interface; keep ConcordiumAnchor
        ├── solana-anchor.ts      # SolanaMemoAnchor (TC1:<head>, finality read-back)
        └── solana-x402-store.ts  # SolanaX402Settlement implementing SettlementAdapter

apps/
├── store-api/                    # Mount multi-rail eligibility gate + @x402/svm paywall + /api/actions/approve/:id
├── demo/                         # Add --chain=solana scenarios (offline SIMULATED + real devnet)
└── site/                         # Interactive Phantom/Solflare Mandate & Guardrail demo page
```

---

## Key Design Contracts

### 1. Mandate Extensions (Backwards-Compatible)
Existing v2 mandates without `chain` or `signature` default to `chain: "concordium"` and remain 100% valid.
```ts
export type ChainId = "concordium" | "solana";

export type PrincipalVerificationMethod =
  | "concordium-id-zk"
  | "solana-attestation"
  | "none";

export interface MandateSignature {
  algorithm: "ed25519";
  publicKey: string;       // base58 Solana pubkey or hex Concordium key
  signature: string;       // base58 or hex signature over canonical mandateHash (excluding signature field)
  signedAt: string;        // ISO 8601
}
```
> **Important**: `mandateHash(m)` hashes the canonical mandate **without** the `signature` field so signing a mandate never changes its `mandateHash`.

### 2. Wallet Guardrail SDK Response (`@trusted-checkout/wallet-sdk`)
Designed to fit directly into Phantom/Solflare transaction-preview cards:
```ts
export interface GuardrailResult {
  verdict: "ALLOW" | "ESCALATE" | "BLOCK";
  code: PolicyCode;
  reason: string;
  policyVersion: string;
  challengeHash: string | null;
  seller: {
    agentId: string;
    verified: boolean;
    source: string;
    mode: IntegrationMode;
  };
  budget: {
    asset: string;
    decimals: number;
    amount: number;
    remainingBefore: number;
    remainingAfter: number;
  };
  escalation?: {
    approvalId: string;
    blinkUrl: string;
    expiresAt: string;
  };
}
```

### 3. Solana Action / Blink Escalation Flow
1. Policy engine returns `HUMAN_APPROVAL_REQUIRED` (`escalate: true`).
2. Orchestrator registers a pending approval (`approvalId`, `challengeHash`, `principalPubkey`, `expiresAt`) and returns `solana-action:https://<store>/api/actions/approve/<approvalId>`.
3. Owner opens the Blink in Phantom or Solflare:
   - `GET /api/actions/approve/:id` renders title ("Approve Agent Checkout"), seller badge status, exact USDC price, remaining budget, and **Approve** / **Reject** buttons.
   - `POST /api/actions/approve/:id` verifies `account === mandate.principalRef` and `now < quote.expiresAt`, returning a zero-SOL Memo approval transaction (`TC1-APPROVE:<challengeHash>`), fee-paid by the store/sponsor.
4. Once confirmed on-chain (or verified in simulated mode), the orchestrator re-evaluates with `humanApproved: true` and proceeds to `@x402/svm` settlement.

---

## Rollout Phases

- **P0 — Core Abstractions & Signed Mandates (Offline)**: Constitution 1.2.0 amendment, `shared` + `mandates` extensions (Ed25519 signing/verification), `ChainAnchor` + `PrincipalVerifier` interfaces, unit tests.
- **P1 — Embeddable Wallet Guardrail SDK (`@trusted-checkout/wallet-sdk`)**: `evaluateAgentCheckout()`, browser-safe `verifyPassport()`, Solana Actions/Blinks handler, and unit/contract tests.
- **P2 — Solana Devnet Rails (`packages/wallet-solana`, `packages/payments`, `packages/settlement`)**: Wallet Standard connector (Phantom/Solflare), `@x402/svm` gasless USDC settlement, Solana Memo (`TC1:<head>`) anchor with read-back, Solana attestation + cross-chain Concordium grant verifiers.
- **P3 — Store API, Demo & Interactive Wallet UI**: Multi-rail `apps/store-api`, `npm run demo:solana` (offline + devnet real mode), and a live Phantom/Solflare connect + mandate + guardrail preview page in `apps/site`.
