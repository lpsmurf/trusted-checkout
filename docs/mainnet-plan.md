# Mainnet plan

From the testnet hackathon build (v1 store + v2 mandated checkout) to paying customers on
Concordium mainnet. Mainnet Agent Registry: CIS-8004 `<10082,0>`, CIS-8 `<10081,0>`.

## 1. Key custody

- Buyer agent keys: per-agent keys in a managed signer (cloud KMS/HSM or a Concordium wallet
  service); agent process gets a signing endpoint scoped to x402 transfers, never the raw key.
- Store sponsor key and anchor key: HSM-backed, separate accounts, separate balances, rotation
  every 90 days and on any incident.
- Principal keys stay in the principal's Concordium wallet; we never hold them.
- No key in env files on developer machines; CI has no signing rights on mainnet.

## 2. Sponsored-transaction abuse controls

- Sponsor only x402 transfers whose requirement was issued by our store for a gated order (badge +
  grant + mandate), matched by payer and nonce.
- Per-agent and per-principal rate limits and daily sponsored-fee caps; global daily sponsor cap
  with alert at 70%.
- Reject sponsorship for agents whose registry status is not Active or whose card hash changed.
- Sponsor account holds only a few days of fees; top-ups are manual and logged.

- Fee economics: on testnet the v2 sponsored transfer (tx c453a7c4…, 635 NRG) cost the sponsor 6.27 test CCD and the RegisterData anchor (531 NRG) 5.24 test CCD. Concordium fees are set in energy and pegged to euro amounts, so on mainnet these are cents per transaction; we still price sponsorship into the order, batch anchors (one per N passports or per hour) and cap sponsorship per agent per day so a misbehaving agent cannot drain the sponsor.

## 3. Smart-contract audit requirements

- v2 uses no custom contract (RegisterData anchor, registry and token are Concordium-provided).
- Any contract we add (escrow, dispute, anchoring registry) requires: written spec, property tests,
  external audit by a firm with Concordium/Rust smart-contract experience, fixed audit findings
  before mainnet, a bug bounty, and an upgrade/pause policy documented in the repo.

## 4. Privacy and data retention

- Keep only: proof hashes, satisfied statements, expiries, badges, mandate hashes, audit events
  (codes, amounts, hashes). No identity attributes, ever (constitution II, IX).
- On chain: only hashes (`TC1:<head>`) and payments. Note in docs that account addresses and
  transfers are public.
- Retention: audit events and spend log 6 years by default (record-keeping obligations), grants
  deleted on expiry + 30 days, run artifacts 90 days unless part of a dispute.
- DPIA before launch; data processing terms for merchants; deletion requests honoured for
  off-chain data that is not under a legal hold.

## 5. Provider onboarding

- Seller agents register in the CIS-8004 Agent Registry, bind their signing keys with Verified by Concordium Keys (CIS-8), and prove the business behind their domain with Verified by Concordium Domain Control. The router's `SellerVerifier` checks all three before a quote is considered.
- Conditional settlement for larger orders moves to Protocol-Level Locks rather than a custom escrow contract.

- Seller agents register on the mainnet Agent Registry with a card carrying `x-trusted-checkout`
  (role, categories, payTo); we check badge, card hash and payTo before listing.
- KYB for merchants (company identity, payout account ownership), category allow-list (eSIM,
  airtime, gift cards, paid APIs), test purchase before going live.
- Quote/confirm endpoint conformance test from the merchant SDK.

## 6. Revocation

- Mandates: principal revokes in the dashboard; revocation is checked at evaluation and again
  before settlement; target propagation < 5 s. Revocation list hashed into the audit chain.
- Sellers: delisted on registry status change, card hash mismatch, repeated quote drift or failed
  deliveries (reputation threshold).
- Grants: expire after 24 h; can be revoked on sanctions-list change.
- Keys: documented rotation and emergency revocation runbook.

## 7. Monitoring

- Alerts: settlement failures, read-back mismatches, sponsor balance, refusal-rate spikes by code,
  anchor lag (head not anchored within 1 h), audit-verify failures (nightly full re-verification).
- Dashboards per merchant: volume, refusals by `PolicyCode`, drift events, delivery failures.
- Status page and incident process with 24 h disclosure for anything touching funds.

## 8. Initial customers

- **HFSP Labs store** (store.hfsp.cloud): eSIMs, top-ups, gift cards. First merchant; same team.
- **Copernicus Beer Amsterdam** (copernicusbeer.xyz): First external EU 18+ pilot merchant (craft beer e-commerce requiring privacy-preserving age verification and EUR PLT checkout).
- Similar digital-goods and age-gated merchants: eSIM resellers, airtime aggregators, gift-card platforms, EU 18+ retail, and paid API providers selling per-call access to agents.
- Agent platforms that need spend controls for their users' agents (Mastra-based agents, MCP-tool marketplaces, Phantom/Solflare wallet ecosystems), integrating the mandate + passport layer on the buyer side.

## 9. Milestones

| Date | Milestone |
|---|---|
| 2027-01-31 | Mainnet registry integration (CIS-8004 + CIS-8 + Domain Control); HFSP store adapter replaces mock catalogue; KMS signer |
| 2027-02-28 | Merchant SDK alpha; regulated PLT x402 settlement with sponsor caps; external pilot integration (Copernicus Beer Amsterdam); DPIA done |
| 2027-03-31 (Q1 end) | Mainnet pilot live with HFSP store + Copernicus Beer Amsterdam; 100+ verified mainnet PLT x402 orders |
| 2027-05-31 | Protocol-Level Locks (PLL) conditional settlement; EU legal entity & EUDI Wallet Relying Party registration initiated |
| 2027-06-30 (Q2 end) | 5 merchants live on mainnet; one agent platform integrated; OpenID4VP / SD-JWT VC EUDI Wallet verifier added to `packages/identity` |
| 2027-09-30 (Q3 end) | Partner QTSP integration for eIDAS 2.0 QEAA Agent Mandates; delegated mandates & cross-merchant reputation; 10+ merchants |
| 2027-12-31 (Q4 end) | Full eIDAS 2.0 private-sector EUDI Wallet readiness (aligned with Dec 2027 mandatory acceptance deadline) & EU AI Act Article 12 enterprise audit exports |

## 10. Business model

- Merchants: per-transaction fee on settled orders (target 0.5-1%), covering sponsored fees.
- Agent platforms: monthly fee per active mandated agent for mandate management, policy engine
  and Accountability Passports.
- Enterprise: audit export and retention add-on (passport archive, regulator-ready reports).
- Not a custodian and not a payment processor: funds move wallet to merchant over x402.

## 11. European Digital Identity (eIDAS 2.0 / EUDI Wallet) Roadmap

To evolve Trusted Checkout's zero-PII eligibility and mandate layer into an officially recognized European trust framework under **eIDAS 2.0 (Regulation (EU) 2024/1183)** without duplicating government PID issuance:

1. **EU Entity & Official EUDI Relying Party Registration (Q2 2027):** Establish an EU operating entity (Netherlands) and register as an official eIDAS 2.0 Relying Party declaring strict data minimization (`age_over_18` / non-sanctioned checks only, preserving Constitution Principle II).
2. **EUDI Wallet Interoperability (`OpenID4VP` + `SD-JWT VC` / `ISO 18013-5 mdoc`, Q2 2027):** Add EUDI Wallet presentation verification as a pluggable `PrincipalVerifier` in `packages/identity` alongside Concordium ID ZKPs and Solana Attestation Service (SAS), enabling European citizens to bind official government EUDI Wallets directly to AI agent spending mandates.
3. **QTSP-Backed QEAA Agent Mandates (Q3–Q4 2027):** Partner with an accredited EU Qualified Trust Service Provider (QTSP) listed on the EU Trusted List (EUTL) to co-issue **AI Agent Spending Mandates** as **Qualified Electronic Attestations of Attributes (QEAAs)**—giving agent spending authority cross-border legal recognition across all 27 EU Member States ahead of the December 2027 private-sector acceptance deadline.
4. **EU Digital Identity Sandboxes & Compliance:** Participate in European Digital Identity (EDI / EWC) pilot consortia and maintain continuous alignment with **GDPR** (formal DPIA, zero PII at rest) and **EU AI Act Article 12** tamper-evident logging.
