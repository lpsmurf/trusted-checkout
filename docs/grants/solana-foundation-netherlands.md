# Grant Application: Trusted Checkout for Solana (Wallet Guardrail, SAS & Blinks)

**Target Grant**: Solana Foundation Netherlands Grants (Superteam Earn)  
**Submit URL**: https://superteam.fun/earn/grants/solana-foundation-netherlands-grants  
**Requested Funding**: **$9,500 USDG** (milestone-based, 3 tranches over 8 weeks)  
**License**: MIT (100% open-source public good)  
**Repository**: https://github.com/lpsmurf/trusted-checkout

---

## 1. Basic Information

**Project Title**
> Trusted Checkout for Solana — Open-Source Wallet Guardrail, SAS Eligibility & Blinks Approval SDK for Agentic Commerce

**One-Line Description**
> Open-source (MIT) spending mandates, Solana Attestation Service (SAS) eligibility gates, Phantom/Solflare Blinks escalations, and Memo-anchored Accountability Passports for AI agents spending USDC on Solana.

**Primary Country of Operations**
> Netherlands *(confirm or adjust to your legal entity/residency)*

**Applicant / Team Contact** *(fill in before submitting)*
- **Name / Entity**: `HFSP Labs / <Your Legal Name>`
- **Email**: `info@hfsp.xyz` *(or personal email)*
- **Telegram**: `t.me/<your-handle>`
- **X (Twitter)**: `x.com/<your-handle>`
- **GitHub**: `github.com/lpsmurf`
- **Solana Wallet Address (USDG)**: `<your-solana-wallet-address>`

---

## 2. Project Overview (Problem & Solution)

**Problem**
> AI agents are starting to pay for APIs, digital goods, and services autonomously over x402, but Solana wallets today treat every transaction as a binary approve/reject. Giving an AI agent a hot keypair or raw wallet access means it can be drained by unverified sellers, price-drifting merchants, or prompt injection—and merchants have no privacy-preserving way to verify that an eligible human (e.g., 18+, non-sanctioned) stands behind the agent before quoting a price.

**Solution**
> **Trusted Checkout** is a **1st Place hackathon-winning** open-source trust and authorization layer for autonomous agentic commerce, now being brought natively to Solana. Instead of giving an AI agent unrestricted wallet authority, a user connects **Phantom, Solflare, or any Wallet Standard wallet** to sign a bounded, expiring, revocable **Ed25519 Spending Mandate** (per-tx cap, total budget, allowed categories, verified sellers only, no quote drift, human-approval threshold).
>
> Every checkout runs through four open-source layers:
> 1. **Solana Attestation Service (SAS) Eligibility Gate (`22zoJMtdu4tQc2PzL74ZUT7FrwgB1Udec8DdW4yw4BdG`)**: Verifies active on-chain SAS attestations for principal eligibility (and seller verification) before any price is returned. Zero PII is stored—only SHA-256 proof hashes, statement labels, and expiries.
> 2. **Embeddable Wallet Guardrail SDK (`@trusted-checkout/wallet-sdk`)**: A browser/extension-safe pre-sign firewall (similar to Blowfish/Blockaid, purpose-built for agentic commerce) that Phantom, Solflare, and dApps can call to get a deterministic `ALLOW | ESCALATE | BLOCK` verdict with stable reason codes (`SELLER_NOT_VERIFIED`, `QUOTE_INCREASED`, `OVER_TOTAL_BUDGET`, `MANDATE_INVALID`, `HUMAN_APPROVAL_REQUIRED`).
> 3. **One-Tap Human Approval via Solana Actions / Blinks (`@trusted-checkout/wallet-solana`)**: When a purchase exceeds the owner's `humanApprovalAbove` threshold, the agent generates a single-use Solana Action / Blink bound to the exact `challengeHash` and quote expiry. The owner approves or rejects in one tap inside Phantom or Solflare.
> 4. **Gasless `@x402/svm` USDC Settlement & Memo-Anchored Accountability Passport**: Payments settle in USDC over `@x402/svm` with fee-payer sponsorship (agents never touch SOL gas). Every policy decision and state transition is hash-chained (canonical JSON, SHA-256), and the chain head is anchored on Solana via the **SPL Memo Program** (`TC1:<head>`), verifiable directly in wallet Activity tabs.

---

## 3. Why Solana & Public Good Value

**Why Solana specifically?**
> Trusted Checkout's UX and economics are uniquely suited to Solana:
> - **Solana Attestation Service (SAS)** provides an open, permissionless on-chain attestation primitive (`22zoJMtdu4tQc2PzL74ZUT7FrwgB1Udec8DdW4yw4BdG`) so any wallet or merchant can verify compliance credentials without building a centralized PII database.
> - **Solana Actions & Blinks + Wallet Standard** turn high-value agent escalations into native, one-tap approval cards inside Phantom and Solflare—no custom mobile push app required.
> - **Sub-second finality, native fee-payer sponsorship (`@x402/svm`), and sub-cent SPL Memo writes** make per-purchase micro-payments and tamper-evident `TC1:<head>` audit anchoring practical at scale.

**Public Good & Open-Source Impact**
> Every core package is **MIT-licensed** and published as standalone TypeScript ESM libraries with zero proprietary lock-in:
> - **For Solana Wallets (Phantom, Solflare, Backpack)**: Drop-in `@trusted-checkout/wallet-sdk` pre-sign guardrail and browser-safe Accountability Passport verifier.
> - **For AI Agent Builders (Solana Agent Kit, Mastra, LangChain, CrewAI)**: Reusable mandate, policy firewall, quote-drift protection, and Blink escalation primitives.
> - **For Solana Merchants & x402 APIs**: Reference SAS-gated, gasless `@x402/svm` paywall middleware that satisfies EU AI Act Article 12-style tamper-evident record-keeping without storing PII.

---

## 4. Proof of Work (Already Built & Verified)

> - **1st Place Winner** — Concordium Trusted Agents Hackathon (Encode Club, Dec 2026) with the v1/v2 Trusted Checkout architecture (550+ passing tests, 6/6 live on-chain integrations, live dashboard & demo video).
> - **Public Repository (MIT)**: https://github.com/lpsmurf/trusted-checkout
> - **Live v2 Dashboard**: https://trusted-checkout-store.vercel.app/dashboard/
> - **Project Site & Demo Video**: https://trusted-checkout.hfsp.cloud · https://youtu.be/lwkvTVJeomE
> - **Solana Foundation Already Shipped in Repo** (`specs/003-wallet-guardrail`):
>   - `packages/mandates`: Ed25519 base58/hex signed mandates, `solana:<pubkey>` principalRef binding, and signed revocation helpers (34 passing tests).
>   - `packages/policy-engine`: Cryptographic Ed25519 mandate verification enforced before every spend decision (19 passing tests).
>   - `packages/wallet-sdk`: Browser/extension-safe `evaluateAgentCheckout()` Guardrail SDK + WebCrypto `verifyPassportChain()` (6 passing tests).
>   - `packages/wallet-solana`: Wallet Standard connector (Phantom/Solflare) + Solana Actions v2 / Blinks `GET`/`POST` approval handler (3 passing tests).
>   - `packages/identity/src/solana-attestation.ts`: Solana Attestation Service (SAS, `22zoJMtdu4tQc2PzL74ZUT7FrwgB1Udec8DdW4yw4BdG`) RPC verifier + cross-chain binding (11 passing tests).
>   - `packages/settlement/src/solana-anchor.ts` & `solana-x402.ts`: SPL Memo Program (`TC1:<head>`) finality read-back anchor + `@x402/svm` settlement adapter (76 passing tests).
>   - Runnable end-to-end Solana demo today: `npm run demo:solana`.

---

## 5. Milestones & Budget Breakdown ($9,500 USDG Total, 8 Weeks)

| Milestone | Timeline | Deliverables (Verifiable on GitHub & Solana Devnet) | Tranche |
|---|---|---|---|
| **M1: Live Solana Devnet SAS, `@x402/svm` & Memo Anchoring** | Weeks 1–2 | • Deploy & document a reference SAS Credential + Schema on Solana devnet (using `sas-lib` / `22zoJMtdu4tQc2PzL74ZUT7FrwgB1Udec8DdW4yw4BdG`) for zero-PII eligibility.<br>• Live fee-payer sponsored `@x402/svm` devnet USDC checkout against `apps/store-api` (agent never holds SOL gas).<br>• Live SPL Memo (`TC1:<head>`) anchoring with finality read-back and Solana Explorer devnet verification links.<br>• Publish `@trusted-checkout/wallet-sdk` and `@trusted-checkout/wallet-solana` alpha packages + CI tests. | **$3,000 USDG** |
| **M2: Phantom & Solflare Wallet Guardrail UI + Live Blinks Escalation** | Weeks 3–5 | • Live hosted Solana Actions v2 / Blinks endpoint (`/api/actions/approve/:id`) tested end-to-end in Phantom and Solflare for `HUMAN_APPROVAL_REQUIRED` escalations.<br>• Interactive Wallet Standard web app (connect Phantom/Solflare, configure/sign/revoke Ed25519 mandates, optional SPL Token delegate spend cap).<br>• Live Wallet Guardrail preview card (`ALLOW` / `ESCALATE` / `BLOCK`) and browser-side Accountability Passport verifier reading devnet Memo anchors. | **$3,500 USDG** |
| **M3: Wallet Partner Integration Kit, Multi-Rail Merchant SDK & Ecosystem Launch** | Weeks 6–8 | • Wallet Partner Integration Guide & reference adapter showing how Phantom/Solflare/Backpack can embed `evaluateAgentCheckout()` in pre-sign transaction screening.<br>• Open-source Merchant SDK for SAS-gated `@x402/svm` digital-goods & paid-API stores (with conformance test suite).<br>• 3-minute Solana technical demo video, full documentation, and public demo/workshop with Superteam Netherlands builders. | **$3,000 USDG** |

**Primary KPI**
> End-to-end open-source Solana devnet & mainnet-ready reference implementation with **3+ external Solana AI agent / merchant integrations** and **100% verified on-chain devnet test runs** (SAS attestation check + gasless `@x402/svm` USDC settlement + Blinks approval + SPL Memo `TC1:<head>` anchor).

---

## 6. Team Background

> **HFSP Labs** — Builders of **Trusted Checkout** (1st Place, Encode Club Concordium Trusted Agents Hackathon, Dec 2026) and the HFSP Labs digital-goods store (`store.hfsp.cloud`). Experienced full-stack TypeScript, Web3, and agentic-systems engineers focused on verifiable, privacy-preserving agent infrastructure and EU-compliant (no-PII, tamper-evident audit) developer tooling.

---

## Pre-Submission Checklist

- [ ] Fill in your personal details in Section 1 (Legal Name, Telegram, X handle, Solana USDG wallet address).
- [ ] Push the new Solana implementation (`specs/003-wallet-guardrail`, `packages/wallet-sdk`, `packages/wallet-solana`, `packages/identity/src/solana-attestation.ts`, `packages/settlement/src/solana-*.ts`, `scripts/demo-solana.ts`) to GitHub so reviewers can inspect the live commits and run `npm run demo:solana`.
- [ ] Submit at **https://superteam.fun/earn/grants/solana-foundation-netherlands-grants** and share the draft in the Superteam Netherlands community for early feedback.
