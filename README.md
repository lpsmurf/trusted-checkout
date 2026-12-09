# Trusted Checkout

**Trusted Checkout is the trust and authorization layer for autonomous commerce. A verified principal issues a bounded spending mandate; the agent discovers registered sellers, verifies their Concordium credentials, routes around untrusted or misbehaving providers, pays through x402, and produces an auditable Accountability Passport.**

*Verified. Blocked. Rerouted. Paid. Proven.*

Site, 3-minute tutorial and pitch deck: https://trusted-checkout-site.vercel.app ([tutorial](https://trusted-checkout-site.vercel.app/tutorial), [deck](https://trusted-checkout-site.vercel.app/deck), [FAQ](https://trusted-checkout-site.vercel.app/faq)).

> **Judges: 3 minutes, nothing to install**
> 1. **Dashboard of the real testnet run** (verified buyer, every seller checked against the live Agent Registry, CheapSIM refused, DriftMobile rerouted, Atlas paid, chain anchored; every integration REAL): https://trusted-checkout-store.vercel.app/dashboard/
> 2. **Buyer agent badge check** (hosted Concordium Agent Registry, testnet Agent #2051, all checks pass): https://agent-registry-mcp.concordium.com/v1/badge-check/JyP9Twictrjsu9cE8DdaH
> 3. **x402 payment to Atlas**, fee sponsored by the store: [a3a72aa6…](https://ccdexplorer.io/testnet/transaction/a3a72aa6dc06c751988af6bcaf74cce8b6361cd22eab31c7201fa90a733a7a57)
> 4. **Audit-chain anchor** (`TC1:<head>` RegisterData, matches the run's chain head): [2e79abe6…](https://ccdexplorer.io/testnet/transaction/2e79abe60571fd1c8884de0c93aef2320341156e02fe10d9c7327bd812f3479a)
> 5. **Refusals, not just the happy path**: the same run's [events](data/runs/full/events.jsonl) and [Accountability Passport](data/runs/full/passport.json) record the refusal (`SELLER_NOT_VERIFIED`) and the reroute (quote drift 7 → 11 CCD); a mandate block (over budget) is in [data/runs/over-budget](data/runs/over-budget/passport.json).
>    **Refusals anchored on testnet** (each anchor reads back as `TC1:<that run's chain head>`):
>    - Unverified seller (CheapSIM only): refused by the live registry check (no badge, `SELLER_NOT_VERIFIED`), no payment. Anchor [2b5386dd…](https://ccdexplorer.io/testnet/transaction/2b5386dd5c5671b707dda54451f0d85d1ddf42595a4ad9b2b7725cfa7dd86205)
>    - Quote drift: DriftMobile 7 to 11 CCD rejected (`QUOTE_INCREASED`), rerouted to Atlas eSIM and paid 8 CCD over x402. Payment [a4fd5fbe…](https://ccdexplorer.io/testnet/transaction/a4fd5fbe72deb9e97cdd35fe602cd9f365005b2ce2bbe3d9ba83a557f2ae6d33), anchor [bcf4edd8…](https://ccdexplorer.io/testnet/transaction/bcf4edd8f5d99d7c7dc89aea7fe4af99f646521d7896a780f7afd9fbaaac3e64)
>    - Over budget: Atlas and DriftMobile verified live, then blocked by the mandate (`OVER_TOTAL_BUDGET`); CheapSIM refused (no badge); no payment. Anchor [12a7d440…](https://ccdexplorer.io/testnet/transaction/12a7d440b0261a90f961c289d70eac997bda082a6e2a600769f456ef5b355f36)
>
> **How it differs from "a shopping agent with a mandate and an ID proof":** that is our first step, not the product. Trusted Checkout adds a trust router that verifies and reroutes sellers, a hash-chained audit log, an Accountability Passport per purchase, an on-chain anchor and an EU AI Act Article 12 record, all on a live x402 store. The ID grant is narrow: one badge, bound to that badge's current on-chain owner and to the exact eligibility policy (by SHA-256 digest), proved against a single-use challenge, valid 24 hours; only the proof hash, the statement and the expiry are stored, never identity attributes.

Built by HFSP Labs for the [Concordium Trusted Agents Hackathon](https://www.encodeclub.com/programmes/concordium-trusted-agents-hackathon) (Encode Club, December 2026). Runs on **Concordium testnet**.

## Where it fits

Concordium's agent stack answers *who is this agent* (Agent Registry, CIS-8004), *who owns it* (Verified by Concordium Keys, CIS-8) and *what business is behind it* (Verified by Concordium Domain Control). Trusted Checkout answers what a merchant needs next: *what may this agent spend*, *is the seller trustworthy and did it keep its quote*, and *can we prove what happened*.

## The problem

An Agent Registry proves that an agent exists. Existence is not authority. Before a merchant (or the agent itself) lets money move, someone has to answer: who does this agent represent, what may it buy, how much, is the seller verified, did the seller change its quote, was payment settled, was the product delivered, and can all of that be checked later by someone else?

## What it does

One checkout flow answers all of those questions:

1. **Principal and mandate.** The owner proves with a **Concordium ID zero-knowledge proof** that they are 18+ and not a national of a sanctioned country (no attributes stored). The owner's mandate bounds the agent: max per purchase, total budget, allowed categories, verified sellers only, no quote increases, human approval above a threshold, expiry, revocation.
2. **Buyer agent identity.** The shopping agent is registered in the **Concordium Agent Registry** (CIS-8004) with a *Verified by Concordium* badge; its Agent Card hash is pinned on chain.
3. **Trust router.** The agent asks every seller for a quote, verifies each seller through a registry verifier (never by name), runs every quote through the **policy firewall**, re-confirms the quote right before paying, and actively refuses or reroutes. In the demo: **CheapSIM** is cheapest but unverified → refused. **DriftMobile** is verified but raises 7 → 11 CCD at confirmation → rejected, rerouted. **Atlas eSIM** is verified and stable → selected.
4. **Pay.** A payment challenge binds recipient, amount, asset, purchase id and quote expiry, with idempotency. Atlas eSIM *is our live store*: it answers HTTP 402 and is paid over **x402 on Concordium** with the fee **sponsored** by the store (the agent pays no gas).
5. **Deliver.** A conditional settlement workflow (state machine `requested → approved → payment_pending → paid → delivered → completed`, with blocked / payment_failed / delivery_failed / refund_pending / refunded). It is not escrow: funds are not held by code.
6. **Prove.** Every policy decision and state transition is a **hash-chained audit event** (canonical JSON, SHA-256). The purchase produces an **Accountability Passport** (JSON, no PII), and the chain head can be **anchored on testnet** with a `RegisterData` transaction (`TC1:<head>`), read back from the chain before it is reported.
7. **Reputation.** A pure, deterministic score per seller computed only from audited outcomes (deliveries, refusals, quote drift, refunds, disputes). No reviews, no LLM.

## Mandated payouts (same trust layer, other direction)

Checkout bounds what an agent may buy. **Mandated payouts** bound what an employer agent may pay out: the registered agent pays pseudonymous recipients who proved the mandate's Concordium ID statement (18+, not a sanctioned nationality), under per-recipient and batch caps. Bad recipients are blocked with a code (expired grant, proof does not verify, over cap, invalid account) while the rest of the batch is paid; every decision and transfer is in the hash-chained audit log and the batch ends in a Payout Passport. `npm run demo:payroll`, details in [`docs/payroll.md`](docs/payroll.md).

## Real vs simulated

| Integration | Status | Evidence |
|---|---|---|
| Agent Registry: buyer agent registered (CIS-8004 `12802.0`), badge `JyP9Twictrjsu9cE8DdaH` | **REAL** | [register tx](https://ccdexplorer.io/testnet/transaction/04076fc3a85bc0b1033e1fd716a208d7835caac7fd0f138f0af7c277e0ff215a), [card URI + hash update tx](https://ccdexplorer.io/testnet/transaction/6dabed2821026f4bd603be49bb007c290d2b6bd9ee49bc1110833f02a0d9ff94) |
| Live badge check of the buyer during a run (`REGISTRY_MODE=real`) | **REAL** when run with network; offline runs label it SIMULATED | hosted Agent Registry `check-badge` |
| Concordium ID ZK proof (18+, nationality not in sanctions set) enforced by the store | **REAL** (store gate) | proof verified against testnet; store keeps hash + expiry only |
| x402 payment to Atlas eSIM (live store), fee sponsored | **REAL** with `SETTLEMENT_MODE=real` | [v1 payment tx](https://ccdexplorer.io/testnet/transaction/d396c8b4ec78d0d6ffd46bf55b566102191141e39f60a2b848d71a1cb5c5ee75) (8 CCD, agent paid 0 fee), [v2 payment tx](https://ccdexplorer.io/testnet/transaction/c453a7c4f87e7019d720844fe1c6d167662014ceb819045fe13c1399846d6c54), [v3 payment tx](https://ccdexplorer.io/testnet/transaction/a3a72aa6dc06c751988af6bcaf74cce8b6361cd22eab31c7201fa90a733a7a57) (live seller checks) |
| Audit-chain anchor (`RegisterData`) | **REAL** with `ANCHOR_MODE=real` | read back from chain before reporting: [v2 anchor tx](https://ccdexplorer.io/testnet/transaction/bf7d1e10cc7ae3751258603a1b37d01033986576a08e4c324ad79dfd0e047ace), [v3 anchor tx](https://ccdexplorer.io/testnet/transaction/2e79abe60571fd1c8884de0c93aef2320341156e02fe10d9c7327bd812f3479a) |
| Seller verification for Atlas, DriftMobile and CheapSIM | **REAL** with `REGISTRY_MODE=real` (offline runs use the local registry fixture, labelled SIMULATED) | hosted Agent Registry `check-badge` for every seller. Atlas eSIM (token 2172, badge `JyP9WE9tbz6BJFMdnp7z7`, register [1ee9c864…](https://ccdexplorer.io/testnet/transaction/1ee9c864b011ad1d3e57997a1ffab1fa19c1c13a191e0d0cc01845ce3f63a585), card pinned [c88fb7fa…](https://ccdexplorer.io/testnet/transaction/c88fb7fa0fe0334356be8ea33279e9739cd40ea17764f7391cbaae04e57c8250)) and DriftMobile (token 2173, badge `JyP9WFFNY1b78NbRdPDRh`, register [0297ecc3…](https://ccdexplorer.io/testnet/transaction/0297ecc38d392f804bfeecb88603cec6e3450de9aa4ca97b67d0b9a59ff628fb), card pinned [64f0ad4a…](https://ccdexplorer.io/testnet/transaction/64f0ad4aa18a5f731d367ae5a0b4d4be55481e7dc2298c83a14a343cece96ad9)) are registered on testnet and owned by the store account; their cards are served byte-for-byte from the store. CheapSIM is unregistered on purpose and is refused live (no badge) |
| eSIM delivery | **SIMULATED** offline; with real payment the store's receipt is used (a testnet mock code, stored as a hash only) | |
| Mandated payouts: CCD transfers from the employer account, read back | **REAL** with `PAYOUT_MODE=real`, SIMULATED offline | `npm run demo:payroll` |
| Payout recipient proofs | **SIMULATED** in the demo (fixtures); `PresentationRecipientVerifier` verifies real Concordium ID presentations | |
| Payment asset | CCD on testnet (the same x402 code supports PLTs such as USDR/EURR) | |

Offline runs label every integration SIMULATED in the terminal, the run file and the dashboard. Nothing is reported as on-chain unless it was read back from the chain.

## Architecture

```
 Principal (owner) ── Concordium ID ZK proof ──► Store gate (grant: proof hash + expiry)
        │
        └─ Mandate (limits, categories, expiry, revocation)
                │
 Buyer agent ───┤ badge ─► Agent Registry (CIS-8004, testnet)
                ▼
          Trust router ── verify ─► SellerVerifier (hosted registry REAL | local fixture SIMULATED)
            │  quote / confirm        Atlas eSIM · CheapSIM · DriftMobile
            ▼
          Policy firewall (tc-policy/1.0.0, stable codes) ──► audit event per decision
            ▼
          Conditional settlement workflow (state machine)
            ├─ x402 challenge (payTo, amount, asset, purchaseId, quote expiry, idempotency)
            │     └─► Atlas = live store: HTTP 402 → signed transfer → sponsored settle on testnet
            ├─ delivery (store receipt | simulated) → evidence hash
            ▼
          Hash-chained audit log ──► Accountability Passport ──► RegisterData anchor (TC1:<head>)
                                                    └─► reputation (pure function) · dashboard
```

Trust boundaries and what is enforced on chain, off chain, simulated, or roadmap: [`docs/architecture.md`](docs/architecture.md).

## Repo layout

```
packages/mandates        mandate schema, validation, hash, expiry, revocation
packages/policy-engine   policy firewall: stable codes + reasons, audited decisions
packages/trust-router    discovery, verification, quote drift, refuse/reroute, demo sellers, local verifier
packages/settlement      bound x402 challenge, idempotency, live-store x402 adapter, simulated adapter, RegisterData anchor
packages/fulfillment     purchase state machine, delivery adapters (store receipt / simulated)
packages/audit-passport  hash-chained audit log, tamper detection, Accountability Passport
packages/reputation      deterministic seller reputation from audited outcomes
packages/registry        Agent Registry: badge check, seller verifier, Agent Card build/validate/hash, MCP client
packages/identity        Concordium ID proof request + verification
packages/payments        x402 Concordium paywall + facilitator (sponsored)
packages/payroll         mandated payouts: payout mandate, per-recipient policy, CCD transfer adapter, Payout Passport
packages/spend-log       store database: challenges, grants, orders, spend log
apps/store-api           the live store (Atlas eSIM): gates, x402 paywall, buyer proof page
apps/agent               Mastra shopping agent + Agent Registry MCP tools
apps/demo                checkout orchestrator + scenarios
apps/dashboard           judge dashboard (static page + tiny server)
data/                    mandate, buyer/seller Agent Cards, local registry fixture, demo runs
specs/                   GitHub Spec Kit: 001 (v1 store), 002 (mandated checkout)
```

## Run it

Node 22, pnpm 9 (`corepack enable`). The workspace uses pnpm; every script below also runs as `npm run <name>`.

```bash
pnpm install
npm run build              # typecheck the whole workspace
npm run lint               # tsc + guard against float money and key logging
npm test                   # all packages (493 tests)
npm run demo               # full scenario: Verified. Blocked. Rerouted. Paid. Proven.
npm run demo:happy         # Atlas only, paid
npm run demo:unverified    # CheapSIM only, refused, nothing paid
npm run demo:quote-drift   # DriftMobile drifts 7 → 11, rerouted to Atlas
npm run demo:over-budget   # 45 of 50 CCD already spent, everything refused
npm run demo:payroll       # mandated payouts: 2 recipients paid, 4 blocked with reasons, Payout Passport
npm run audit:verify       # verify data/runs/latest chain + passport
npm run audit:tamper-test  # edit an old event in a copy: detected
npm run audit:anchor       # anchor the latest chain head (SIMULATED unless ANCHOR_MODE=real)
npm run card:verify        # validate Agent Cards, print canonical and hosted-bytes hashes
npm run register:dry-run   # CIS-8004 registration payload for a seller card, nothing sent
npm run register-seller -- --seller=atlas-esim --dry-run   # register a demo seller (drop --dry-run to send; SELLER_OWNER_WALLET)
npm run dashboard          # http://localhost:4000 shows the latest run
npm run submission:verify  # docs, runs, no secrets, explorer links (add -- --online to read txs back)
```

### Real testnet mode

On a machine holding the testnet key exports (never commit them):

```bash
REGISTRY_MODE=real \
SETTLEMENT_MODE=real STORE_URL=https://trusted-checkout-store.vercel.app AGENT_BADGE=JyP9Twictrjsu9cE8DdaH AGENT_WALLET=./agent.export \
ANCHOR_MODE=real ANCHOR_WALLET=./owner.export \
npm run demo
npm run audit:verify && npm run submission:verify -- --online
```

The store only sells to the badge if its on-chain owner has a fresh eligibility grant (24 h): prove at `https://trusted-checkout-store.vercel.app/?badge=JyP9Twictrjsu9cE8DdaH` first. v1 setup (accounts, deploy, registration): [`docs/RUNBOOK.md`](docs/RUNBOOK.md).

### Environment variables

See [`.env.example`](.env.example). v2 adds: `REGISTRY_MODE`, `SETTLEMENT_MODE`, `ANCHOR_MODE` (`real` to use testnet), `STORE_URL`, `AGENT_BADGE`, `AGENT_WALLET` (or `AGENT_ACCOUNT` + `AGENT_PRIVATE_KEY`), `ANCHOR_WALLET` (or `ANCHOR_ACCOUNT` + `ANCHOR_PRIVATE_KEY`, falls back to `OWNER_WALLET`), `CONCORDIUM_NODE_URL`, `HUMAN_APPROVE=yes` (approve purchases above the threshold).

## Test results

`pnpm -r test` on a fresh clone, 9 Dec 2026: **493 passed, 0 failed** (fulfillment 132, settlement 69, demo 44, audit-passport 42, registry 34, payroll 33, mandates 29, store-api 27, agent 21, trust-router 18, policy-engine 18, spend-log 11, reputation 8, identity 7). Covered: canonical Agent Card hashing, invalid card rejection, mandate expiry, per-purchase and total-budget limits, disallowed category, unverified seller, quote drift, approval threshold, deterministic selection, valid and invalid state transitions, idempotent purchase processing, valid and tampered audit chains, deterministic reputation, passport schema.

## Limitations

- The demo sellers' testnet registrations are owned by the store account (one operator), not by independent businesses; on mainnet each seller registers its own agent.
- Settlement is a conditional workflow, not escrow; refunds after a delivery failure are manual.
- The eSIM codes are testnet mock codes, not redeemable.
- Payment uses CCD on testnet; a PLT stablecoin is the production asset.

## Record keeping (EU AI Act Article 12)

Automatic, tamper-evident event logs, an Accountability Passport per purchase, the chain head anchored on testnet, and a lawful route from agent to accountable owner (badge → on-chain owner account → Concordium ID, disclosed only through Concordium's Identity Disclosure Process on court order). No personal data in logs. Details: [`docs/eu-ai-act-article-12.md`](docs/eu-ai-act-article-12.md).

## Mainnet plan

Key custody, sponsored-transaction abuse controls, audits, privacy and retention, provider onboarding, revocation, monitoring, customers, milestones and business model: [`docs/mainnet-plan.md`](docs/mainnet-plan.md).

## Submission links

- Demo video: _TBD_
- Live store (Atlas eSIM, testnet): https://trusted-checkout-store.vercel.app
- Dashboard (latest real run): https://trusted-checkout-store.vercel.app/dashboard/
- Agent Registry (testnet), our agent: **Agent #2051**, badge `JyP9Twictrjsu9cE8DdaH`, active, native, Verified by Concordium, listed at https://testnet-agent-registry.concordium.com/dashboard (switch the network to Testnet). Hosted badge check, every check passing (card fetched, on-chain hash matches, owner and contracts match): https://agent-registry-mcp.concordium.com/v1/badge-check/JyP9Twictrjsu9cE8DdaH ([screenshot](docs/img/agent-registry-2051.png))
- CCDExplorer, agent registration: [04076fc3a85b…](https://ccdexplorer.io/testnet/transaction/04076fc3a85bc0b1033e1fd716a208d7835caac7fd0f138f0af7c277e0ff215a), Agent Card URI + hash update: [6dabed282102…](https://ccdexplorer.io/testnet/transaction/6dabed2821026f4bd603be49bb007c290d2b6bd9ee49bc1110833f02a0d9ff94)
- CCDExplorer, sponsored x402 payment (v1): [d396c8b4ec78…](https://ccdexplorer.io/testnet/transaction/d396c8b4ec78d0d6ffd46bf55b566102191141e39f60a2b848d71a1cb5c5ee75)
- CCDExplorer, v2 payment to Atlas: [c453a7c4f87e…](https://ccdexplorer.io/testnet/transaction/c453a7c4f87e7019d720844fe1c6d167662014ceb819045fe13c1399846d6c54) (8 CCD x402 payment to the store account, verified on chain)
- CCDExplorer, audit anchor: [bf7d1e10cc7a…](https://ccdexplorer.io/testnet/transaction/bf7d1e10cc7ae3751258603a1b37d01033986576a08e4c324ad79dfd0e047ace) (RegisterData of the v2 run's audit-chain head, read back and matched)

## Spec-driven development

Built with [GitHub Spec Kit](https://github.github.io/spec-kit/): constitution [`.specify/memory/constitution.md`](.specify/memory/constitution.md) (v1.1.0), specs [`001-trusted-checkout`](specs/001-trusted-checkout) and [`002-mandated-checkout`](specs/002-mandated-checkout).

## License and attribution

MIT, HFSP Labs. Uses `@concordium/web-sdk`, `@x402/*` (x402 Concordium scheme), Mastra and the hosted Concordium Agent Registry API and MCP server.
