# Concordium Grant Application: Trusted Checkout (Mainnet Production & Multi-Merchant Rollout)

**Submit URL**: https://www.concordium.com/grant-application  
**Primary Track**: **Agentic payments and commerce** *(Secondary alignment: Agent identity and accountability, Guardrails and audit trails, Stablecoins and settlement)*  
**Status**: **1st Place Winner** — Concordium Trusted Agents Hackathon (Encode Club, Dec 2026)  
**Repository (MIT)**: https://github.com/lpsmurf/trusted-checkout

> **Important Eligibility Note:** Concordium grants are disbursed to **registered companies** (not individuals). Make sure you enter your registered company name, company registration number *(not VAT/tax ID)*, jurisdiction, and registered office address in Section 2.

---

## 1. Authorised Representative Info *(fill in before submitting)*

- **First Name**: `<Your First Name>`
- **Surname**: `<Your Surname>`
- **Business Email**: `info@hfsp.xyz` *(or company email)*
- **Position**: `Founder / Co-Founder` *(adjust as appropriate)*
- **GitHub**: `https://github.com/lpsmurf`
- **X (Twitter)**: `https://x.com/<your-handle>`
- **Telegram**: `https://t.me/<your-handle>`

---

## 2. Applicant (Company) Details *(fill in before submitting)*

- **Full Legal Company Name**: `<Registered Company Name — e.g. HFSP Labs ...>`
- **Company Registration Number** *(NOT tax ID / VAT / EIN)*: `<Company Registration Number>`
- **Jurisdiction of Incorporation**: `<Country / Jurisdiction>`
- **Registered Office Address**: `<Full Registered Office Address>`
- **Website**: `https://hfsp.xyz` *(or `https://trusted-checkout.hfsp.cloud`)*
- **Company LinkedIn Profile**: `<Company LinkedIn URL>`
- **Team Size**: `2 to 5` *(adjust if needed)*

---

## 3. Pitch & Documentation

**Pitch Deck Link** *(public, no access request required)*
> https://trusted-checkout.hfsp.cloud/slides

**Supporting Docs & Links** *(one per line)*
> https://github.com/lpsmurf/trusted-checkout
> https://trusted-checkout.hfsp.cloud
> https://trusted-checkout-store.vercel.app/dashboard/
> https://youtu.be/lwkvTVJeomE
> https://agent-registry-mcp.concordium.com/v1/badge-check/JyP9Twictrjsu9cE8DdaH
> https://ccdexplorer.io/testnet/transaction/a3a72aa6dc06c751988af6bcaf74cce8b6361cd22eab31c7201fa90a733a7a57
> https://ccdexplorer.io/testnet/transaction/2e79abe60571fd1c8884de0c93aef2320341156e02fe10d9c7327bd812f3479a

---

## 4. Project Overview

**Project Name**
> Trusted Checkout (by HFSP Labs)

**Selected Primary Track**
> Agentic payments and commerce

**One-Line Summary**
> The trust, mandate, and Accountability Passport layer for AI agents buying digital goods on Concordium mainnet via CIS-8004, Concordium ID ZK proofs, and gasless PLT x402 settlement.

**Core Narrative (What the product does, current status/traction, who uses it, and which parts of Concordium will be integrated)**
> **What Trusted Checkout Does**
> An Agent Registry proves that an AI agent exists—existence is not spending authority. Before money moves, merchants and owners need answers to five questions: *Who is the accountable human behind this agent? What may it buy and for how much? Is the seller verified? Did the seller keep its quote? And can an auditor verify every decision later without exposing personal data?*
>
> Trusted Checkout answers all five in a single checkout flow: **Verified. Blocked. Rerouted. Paid. Proven.**
> 1. **Gate Before Price (Non-Negotiable):** Merchants return no price, no HTTP 402 payment requirement, and no fulfillment until the buyer agent's *Verified by Concordium* badge resolves to an Active, hash-matched CIS-8004 agent **and** its on-chain owner holds a fresh Concordium ID zero-knowledge eligibility grant (18+, non-sanctioned nationality). Zero PII is stored—only proof hashes, statement labels, and expiries.
> 2. **Bounded Spending Mandates & Policy Firewall (`tc-policy/1.0.0`):** Owners issue bounded, expiring, revocable mandates (per-purchase cap, total budget, allowed categories, verified sellers only, no quote drift, human-approval threshold). Every candidate seller is verified live against the Agent Registry and re-confirmed before settlement; unverified or price-drifting sellers are deterministically refused or rerouted.
> 3. **Gasless x402 Settlement & Accountability Passports:** Payments settle over `@x402/concordium` with merchant/facilitator fee sponsorship so users and agents never touch CCD for gas. Every decision and state transition is appended to a canonical JSON SHA-256 hash chain, producing an **Accountability Passport** whose chain head is anchored on Concordium (`RegisterData TC1:<head>`) and read back for EU AI Act Article 12-aligned record keeping.
>
> **Current Status & Traction**
> - **1st Place Winner**, Concordium Trusted Agents Hackathon (Encode Club, December 2026).
> - Production-grade TypeScript ESM monorepo (MIT, 550+ passing tests, CI-verified) with **6 of 6 live Concordium testnet integrations**: CIS-8004 Buyer Agent #2051 and two Seller Agents registered on-chain, live hosted `check-badge` verification, live Concordium ID ZK proof gate, live sponsored `@x402/concordium` payment, and live `RegisterData` audit-chain anchoring read back from testnet.
> - First commercial merchant ready for pilot: **HFSP Labs Store (`store.hfsp.cloud`)** selling digital goods (eSIMs, mobile top-ups, gift cards), plus an open-source Merchant SDK and multi-wallet Guardrail SDK (`@trusted-checkout/wallet-sdk`) that also bridges Concordium ID compliance grants to external wallets.
>
> **Concordium Components Integrated (Mainnet Grant Scope)**
> 1. **Mainnet Agent Registry (CIS-8004 `<10082,0>`) & Verified by Concordium Keys (CIS-8 `<10081,0>`) + Domain Control:** Seller verification upgraded to check all three on mainnet before any quote is accepted.
> 2. **Concordium ID Zero-Knowledge Proofs:** Mainnet 18+ and sanctions-set verification (`verifyPresentation` against mainnet cryptographic parameters), plus cross-chain grant binding so Concordium ID serves as the compliance/identity rail even for external wallet ecosystems.
> 3. **Protocol-Level Tokens (PLTs) over `@x402/concordium` (Sponsored Transactions):** Replace testnet CCD with regulated mainnet PLT stablecoins (e.g., EURQ / USDR) with sponsor abuse caps, rate limits, and KMS/HSM-backed signing.
> 4. **Protocol-Level Locks (PLL):** Conditional settlement / bounded escrow for higher-value orders above a mandate threshold without custom smart-contract risk.
> 5. **On-Chain `RegisterData` (`TC1:<head>`) Batched Anchoring:** Mainnet tamper-evident Accountability Passport anchoring with nightly automated re-verification and EU AI Act Article 12 audit exports.

---

## 5. Proposed 3-Tranche Milestone Plan (Aligned with Concordium's Payout Structure)

> *Note: Adjust the requested CCD total to match your team's 4–6 month mainnet engineering + security/DPIA budget. Concordium structures payouts across 3 tranches (Signing → Build → Milestone Accomplished, with the largest share on completion).*

| Tranche | Milestone | Verifiable Deliverables | Target |
|---|---|---|---|
| **Tranche 1 (Signing — ~20%)** | Grant Agreement & Mainnet Architecture Kickoff | • Executed grant agreement; mainnet CIS-8004 `<10082,0>` & CIS-8 `<10081,0>` integration spec; KMS/HSM custody architecture & DPIA initiated. | Month 1 |
| **Tranche 2 (Build — ~30%)** | Mainnet Pilot Infrastructure & Merchant SDK Alpha | • Mainnet Agent Registry (CIS-8004 + CIS-8 + Domain Control) live in `packages/registry`.<br>• Regulated **PLT stablecoin** (`@x402/concordium`) sponsored settlement with per-agent/global sponsor abuse caps.<br>• **HFSP Labs Store (`store.hfsp.cloud`)** real digital-goods adapter (eSIMs, top-ups, gift cards) replacing mock catalogue.<br>• Merchant SDK alpha + conformance test suite + batched `RegisterData` anchoring. | Months 2–3 |
| **Tranche 3 (Milestone Accomplished — ~50%)** | Mainnet Launch, Protocol-Level Locks & External Merchant Onboarding | • **HFSP Labs Store live on Concordium Mainnet** with real PLT settlement and verified Accountability Passports on CCDExplorer.<br>• **Protocol-Level Locks (PLL)** conditional settlement enabled for orders above threshold.<br>• **3–5 external merchants / agent platforms onboarded** using the Merchant SDK & Wallet Guardrail SDK (with Concordium ID ZK gating).<br>• Security review, DPIA completed, monitoring/status page live, and public EU AI Act Article 12 compliance pack published. | Months 4–6 |
