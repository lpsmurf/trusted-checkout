# Feature Specification: Wallet Guardrail & Multi-Wallet Support (Phantom, Solflare & Wallet Standard)

**Feature Branch**: `003-wallet-guardrail`

**Created**: 2026-12-18

**Status**: Draft

**Input**: Extend Trusted Checkout into both:
1. An **embeddable Wallet-Native Guardrail SDK** that Solana wallets (Phantom, Solflare, and any Wallet Standard wallet) can integrate into their signing, escalation, and Activity UX, and
2. **Multi-wallet support inside Trusted Checkout** (store, demo, and dashboard) so users can connect Phantom or Solflare on Solana devnet, issue signed agent mandates, approve escalated purchases via Solana Actions / Blinks, settle gaslessly over x402 (`@x402/svm`), and verify Memo-anchored Accountability Passports.

**Baseline**:
- v1 (`specs/001-trusted-checkout`): live Concordium testnet store, CIS-8004 Agent Registry gate, Concordium ID ZK proof gate, sponsored x402 paywall, append-only spend log.
- v2 (`specs/002-mandated-checkout`): chain-agnostic `mandates`, `policy-engine`, `trust-router`, `fulfillment`, `audit-passport`, and `reputation` packages, plus Concordium testnet settlement and `RegisterData` anchoring.
- v3 (`003-wallet-guardrail`) reuses the v2 core untouched and introduces chain-agnostic adapters + a Wallet Guardrail SDK for Phantom, Solflare, and Wallet Standard wallets.

---

## Product Surface (Dual Form Factor)

| Surface | Audience | What it provides |
|---|---|---|
| **1. Embeddable Wallet Guardrail SDK (`@trusted-checkout/wallet-sdk`)** | Wallet teams (Phantom, Solflare, Backpack) | Pre-sign `evaluateAgentCheckout()` guardrail (like Blowfish/Blockaid, purpose-built for agentic commerce): returns policy verdict, seller verification, quote-drift check, remaining mandate budget, and structured card fields for wallet confirmation screens; plus Mandate Manager + Passport Activity verifier. |
| **2. Multi-Wallet Trusted Checkout (Store + Demo + Blinks)** | End users, merchants, wallet partners testing live | Connect Phantom or Solflare via Wallet Standard on devnet; sign & revoke agent mandates with Ed25519; approve `HUMAN_APPROVAL_REQUIRED` escalations via a one-tap **Solana Action / Blink**; settle in devnet USDC over gasless `@x402/svm`; verify `TC1:<head>` anchored via Solana Memo. |

---

## Pluggable Principal Identity on Solana

Phantom and Solflare do not natively hold Concordium ID zero-knowledge credentials. To preserve **Constitution Principle II (No PII at Rest)** and **Principle III (Gate Before Price)**, `003-wallet-guardrail` introduces a pluggable `PrincipalVerifier` interface supporting **both** paths:

| Method (`principalVerification.method`) | How eligibility is proved | Privacy & Trust Property |
|---|---|---|
| `"concordium-id-zk"` (existing + cross-chain bound) | Owner proves 18+ and non-sanctioned nationality with Concordium ID ZK proof, and signs a single-use challenge binding that 24 h grant to a Solana pubkey (`solana:<base58>`). | Highest assurance; zero PII stored; keeps Concordium as the compliance/identity rail while settling on Solana. |
| `"solana-attestation"` (Solana-native) | Owner presents an active on-chain attestation (e.g., Solana Attestation Service / Civic Pass / zkPass) verified by RPC for the connected Phantom/Solflare pubkey. | Zero second-wallet friction; native Phantom/Solflare UX; only attestation PDA/hash, policy digest, and expiry are stored (no PII). |
| `"none"` (offline / non-age-gated demos only) | Explicitly labelled `mode: "SIMULATED"` or non-restricted category; refused by age/sanctions-gated stores per Principle III. | Never bypasses store eligibility gates. |

---

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Sign & Enforce an Agent Spending Mandate from Phantom or Solflare (Priority: P1)

A user opens the Trusted Checkout mandate page, connects Phantom or Solflare (via Wallet Standard), configures limits (e.g. 20 USDC max per purchase, 50 USDC total budget, `esim` + `airtime`, `requireVerifiedSeller: true`, `allowQuoteIncrease: false`, `humanApprovalAbove: 15 USDC`), and signs the canonical mandate payload with Ed25519 (`signMessage`). The buyer agent can now spend only within that signed mandate; revoking it immediately blocks further purchases.

**Why this priority**: Establishes wallet-native authority (Principle VII) for Phantom/Solflare users without handing raw wallet keys to the AI agent.

**Independent Test**: Unit + integration test signs a canonical mandate with an Ed25519 keypair, verifies the signature and `mandateHash`, runs the policy engine (`ALLOWED` within bounds, `OVER_TOTAL_BUDGET` / `MANDATE_REVOKED` / `MANDATE_INVALID` on tamper or revocation).

**Acceptance Scenarios**:

1. **Given** a connected Phantom or Solflare wallet, **When** the user signs a mandate, **Then** the mandate records `chain: "solana"`, `principalRef: "solana:<pubkey>"`, `signature` (Ed25519 over `mandateHash`), and validates cleanly via `validateMandate()` + `verifyMandateSignature()`.
2. **Given** any field in a signed mandate is mutated after signing (e.g. raising `maxPerPurchase`), **When** the policy engine evaluates a quote, **Then** it refuses with `MANDATE_INVALID` before any payment challenge is created.
3. **Given** the user clicks Revoke in the wallet UI (signed revocation message), **When** the agent retries a purchase, **Then** the policy engine refuses with `MANDATE_REVOKED`.

---

### User Story 2 - Pre-Sign Wallet Guardrail Evaluation (`@trusted-checkout/wallet-sdk`) (Priority: P1)

A wallet (Phantom or Solflare) intercepts an agent-initiated checkout request or transaction and calls `evaluateAgentCheckout(request)` from `@trusted-checkout/wallet-sdk`. The SDK verifies the seller, evaluates the signed mandate and quote drift, and returns a deterministic, UI-ready guardrail payload (`ALLOW` / `ESCALATE` / `BLOCK`) with stable `PolicyCode` reasons and zero PII.

**Why this priority**: This is the core feature wallets actually embed—turning Trusted Checkout's policy engine into a drop-in signing-screen guardrail.

**Independent Test**: Calling `evaluateAgentCheckout()` with the three demo sellers returns: CheapSIM -> `BLOCK` (`SELLER_NOT_VERIFIED`), DriftMobile -> `BLOCK` (`QUOTE_INCREASED`), Atlas (8 USDC) -> `ALLOW`, Atlas (18 USDC, above 15 USDC threshold) -> `ESCALATE` (`HUMAN_APPROVAL_REQUIRED`).

**Acceptance Scenarios**:

1. **Given** a seller without a valid registry badge or hash-matched Agent Card, **When** the wallet calls `evaluateAgentCheckout()`, **Then** `verdict` is `"BLOCK"`, `code` is `"SELLER_NOT_VERIFIED"`, and `warnings` includes a human-readable explanation for the wallet UI.
2. **Given** a valid quote within mandate limits, **When** `evaluateAgentCheckout()` runs, **Then** it returns `verdict: "ALLOW"`, remaining budget after spend, seller verification badge metadata, and a bound `challengeHash`.
3. **Given** a wallet or RPC outage during seller or attestation verification, **When** `evaluateAgentCheckout()` runs, **Then** it fails closed (`verdict: "BLOCK"`), never silently allowing spend.

---

### User Story 3 - One-Tap Human Approval via Solana Action / Blink (Priority: P1)

An agent finds a verified seller whose quote (18 USDC) is within `maxPerPurchase` (20 USDC) and `totalBudget` (50 USDC), but exceeds `humanApprovalAbove` (15 USDC). The policy engine returns `HUMAN_APPROVAL_REQUIRED` and generates a single-use **Solana Action / Blink URL** bound to the exact `challengeHash` and expiry. Opening the Blink in Phantom or Solflare displays the seller, amount, remaining budget, and Approve / Reject actions. Signing the approval resumes the purchase; letting it expire or rejecting it terminates the purchase cleanly.

**Why this priority**: Phantom and Solflare both natively support Solana Actions / Blinks, making human-in-the-loop escalation feel completely native without custom mobile push infrastructure.

**Independent Test**: `GET /api/actions/approve/:approvalId` returns a valid Solana Actions v2 JSON payload; `POST /api/actions/approve/:approvalId` validates the principal's pubkey and returns a signable Memo/approval transaction or signed approval receipt bound to `challengeHash`.

**Acceptance Scenarios**:

1. **Given** an escalated purchase (`HUMAN_APPROVAL_REQUIRED`), **When** a wallet fetches the Action `GET` endpoint, **Then** it receives the seller name, verified badge status, exact USDC amount, remaining budget, and expiry.
2. **Given** the wrong wallet pubkey (not `mandate.principalRef`) attempts to approve the Blink, **When** `POST` is called, **Then** the server rejects it with HTTP 403 (`principal_mismatch`).
3. **Given** the quote expired before the user tapped Approve, **When** `POST` is called, **Then** the server rejects it (`QUOTE_EXPIRED`) and no payment settles.

---

### User Story 4 - Gasless x402 Settlement on Solana Devnet & Memo-Anchored Passport (Priority: P1)

Once approved, the buyer agent settles the bound `PaymentChallenge` against the store using `@x402/svm` (USDC on Solana devnet) with the store/facilitator acting as the Solana fee-payer so neither the agent nor the owner needs SOL for gas (Principle V). After settlement is read back as finalized on Solana devnet (`verifiedOnChain: true`), the audit chain head is anchored via the **Solana Memo Program** (`TC1:<head>`), read back, and displayed in the dashboard and wallet Activity verifier.

**Why this priority**: Completes the end-to-end "Verified. Blocked. Rerouted. Paid. Proven." loop on Solana rails with full `REAL` vs `SIMULATED` honesty (Principle VIII).

**Independent Test**: Offline mode (`SETTLEMENT_MODE=simulated ANCHOR_MODE=simulated`) runs all scenarios with `mode: "SIMULATED"` and `txHash: null`. Real devnet mode (`SETTLEMENT_MODE=real ANCHOR_MODE=real CHAIN=solana`) settles devnet USDC with fee sponsorship, anchors `TC1:<head>` via Memo, and passes `audit:verify` + read-back verification.

**Acceptance Scenarios**:

1. **Given** a valid eligibility grant (via Solana attestation or cross-chain Concordium ID) and approved mandate, **When** the agent pays via `@x402/svm`, **Then** the facilitator pays the SOL transaction fee, the USDC transfer matches `challenge.payTo` and `challenge.amount` exactly, and `verifiedOnChain` is `true` only after finality read-back.
2. **Given** a completed or refused run on Solana, **When** the anchor step runs in real mode, **Then** a Solana Memo transaction containing `TC1:<chainHead>` is submitted, finalized, and read back from RPC, with a Solana Explorer devnet link in the Accountability Passport.
3. **Given** an offline run without devnet keys, **When** the demo executes, **Then** every integration reports `mode: "SIMULATED"` and never fabricates a transaction signature.

---

### User Story 5 - Pluggable Principal Eligibility Gate in Store API (Priority: P2)

The store (`apps/store-api`) enforces **Principle III (Gate Before Price)** for both Concordium and Solana buyers. Before returning any price or HTTP 402 payment requirement, the store verifies: (1) an active, hash-matched agent badge, and (2) an unexpired eligibility grant bound to the agent's owner and paying wallet—satisfied either by a Concordium ID ZK proof (direct or bound to a Solana pubkey) or a verified Solana attestation.

**Why this priority**: Ensures Solana/Phantom/Solflare support never weakens the store's non-negotiable compliance and anti-abuse gates.

**Independent Test**: `POST /orders/:productId` without a valid grant returns HTTP 403 (`eligibility_missing` / `grant_stale`) and reveals no price; with a valid Solana attestation or cross-chain Concordium grant, it returns HTTP 402 with the `@x402/svm` payment requirement.

---

## Non-Functional & Security Requirements

- **No PII at Rest (Principle II)**: Never store DOB, nationality, name, or raw attestation payloads. Store only proof/attestation hashes, satisfied statement strings, policy digest, pubkey/badge references, and expiries.
- **Fail-Closed Verification**: RPC errors, expired attestations, invalid Ed25519 mandate signatures, or unreachable registries MUST refuse spend (`BLOCK`).
- **Integer Minor Units Only**: All USDC amounts are integer minor units (`decimals: 6`, e.g., `8_000_000` for 8 USDC). No floats; enforced by `npm run lint`.
- **No Raw Private Keys in Agent or Browser**: Owner keys stay inside Phantom/Solflare; agent signing uses a scoped delegate/session key or dedicated devnet keypair in local env (never committed, never logged).
- **Honest Integrations (Principle VIII)**: Every Solana attestation, x402 settlement, and Memo anchor explicitly reports `mode: "REAL" | "SIMULATED"` and sets `verifiedOnChain: true` only after RPC read-back.

---

## Out of Scope (v3)

- Solana Mainnet real-money settlement (devnet only until external security audit and DPIA are completed).
- Custom Solana escrow / dispute Rust smart contracts (v3 uses standard SPL Token transfers, SPL Token delegates, and the Memo Program; custom escrow remains a separate audited milestone).
- Custodial wallet hosting or holding owner seed phrases.
