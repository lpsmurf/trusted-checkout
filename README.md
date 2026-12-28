<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./assets/hero-dark.svg" />
  <source media="(prefers-color-scheme: light)" srcset="./assets/hero-light.svg" />
  <img src="./assets/hero-dark.svg" alt="Trusted Checkout: an AI agent buys only inside a signed mandate, from verified sellers, and leaves a proof on Concordium. Verified, Blocked, Rerouted, Paid, Proven." width="100%" />
</picture>

<br/>

[![CI](https://github.com/lpsmurf/trusted-checkout/actions/workflows/ci.yml/badge.svg)](https://github.com/lpsmurf/trusted-checkout/actions/workflows/ci.yml)
![1st Place](https://img.shields.io/badge/Encode%20Hackathon-1st%20Place%20Winner-F59E0B)
![License: MIT](https://img.shields.io/badge/license-MIT-blue)
![Concordium](https://img.shields.io/badge/Concordium-testnet-2B59FF)
![Solana](https://img.shields.io/badge/Solana-devnet%20%2B%20SAS-14F195)
![TypeScript](https://img.shields.io/badge/TypeScript-ESM-3178C6?logo=typescript&logoColor=white)
![x402](https://img.shields.io/badge/payments-x402-111111)
![No PII](https://img.shields.io/badge/identity%20attributes-never%20stored-3DDC97)

**Trusted Checkout lets an AI agent spend money only inside a mandate its owner signed, only with verified sellers, and proves every purchase on chain.**

**1st Place Winner** — [Concordium Trusted Agents Hackathon](https://www.encodeclub.com/programmes/concordium-trusted-agents-hackathon) (Encode Club, December 2026) · Expanding to **Solana** (Phantom, Solflare, SAS, Blinks & `@x402/svm`) ·
[site](https://trusted-checkout.hfsp.cloud) · [live dashboard](https://trusted-checkout-store.vercel.app/dashboard/) ·
[deck](https://trusted-checkout.hfsp.cloud/slides) · [3-minute tutorial](https://trusted-checkout.hfsp.cloud/tutorial) · [demo video](https://youtu.be/lwkvTVJeomE)

<br/>

<img src="./assets/concordium-trusted-agents-hackathon-winner-certificate.png" alt="1st Place Winner Certificate — Concordium Trusted Agents Hackathon (Encode Club)" width="680" />

</div>

---

<div align="center">

### Verified. Blocked. Rerouted. Paid. Proven.

<sub>Every seller checked against the live Agent Registry · the owner proves who they are before any price is shown · limits the agent cannot talk past · a hash-chained record anchored on Concordium</sub>

</div>

| | If you care about… | …this is the evidence |
|:--:|----------------------|-----------------------|
| 🪪 | **Concordium: does the agent stack hold up in a real purchase?** | Buyer Agent #2051 and two seller agents are registered (CIS-8004 `12802.0`). Every run checks all three live with the hosted `check-badge`, and an unregistered seller is refused. |
| 🛒 | **Merchants: who is behind this agent?** | The store returns no price until the agent's owner has proved 18+ and a non-sanctioned nationality with a Concordium ID zero-knowledge proof. The grant names one badge and one paying wallet. |
| 🧾 | **Owners: what may my agent spend?** | A mandate caps each purchase (20 CCD), the total (50 CCD), categories and price changes, and asks a person above 15 CCD. The store adds 100 CCD per badge per 24 h. |
| 🔍 | **Auditors: can I check what happened?** | Every decision is a hash-chained event. Each run ends in an Accountability Passport, and its chain head is written to Concordium (`TC1:<head>`) and read back before success is reported. |
| ⚖️ | **Compliance: EU AI Act Article 12?** | Automatic, tamper-evident logs, no personal data in them, and a lawful route from agent to accountable owner. See [docs/eu-ai-act-article-12.md](docs/eu-ai-act-article-12.md). |

<div align="center">

**6 of 6 integrations REAL in the latest run** · **583 tests passing** · **3 sellers checked live** · **24 audited events per purchase** · **0 identity attributes stored**

<sub>**TypeScript** ESM monorepo · pnpm · `@concordium/web-sdk` · x402 · Mastra · Concordium testnet · MIT</sub>

</div>

---

An Agent Registry proves that an agent exists. Existence is not authority. Before money moves, someone
has to answer: who does this agent represent, what may it buy and for how much, is the seller verified,
did the seller keep its quote, was payment settled and the product delivered, and can someone else check
all of that later? Trusted Checkout answers those questions in one checkout flow, against a live x402 store.

> **Constitutional rule (non-negotiable):** gate before price. No price, payment requirement or fulfilment
> goes to an agent unless its badge resolves to an active, hash-matched registry agent **and** its owner
> holds a valid eligibility grant ([constitution](.specify/memory/constitution.md) v1.1.0, principle III).

> Testnet only. CCD on Concordium testnet, eSIM codes are testnet mock codes. Nothing here is a product you can buy yet.

## Judges: 3 minutes, nothing to install

1. **Dashboard of the real testnet run**: every seller checked against the live Agent Registry, CheapSIM refused, DriftMobile rerouted, Atlas paid, chain anchored. Every integration REAL. https://trusted-checkout-store.vercel.app/dashboard/
2. **Buyer agent badge check** (hosted Concordium Agent Registry, testnet Agent #2051, all checks pass): https://agent-registry-mcp.concordium.com/v1/badge-check/JyP9Twictrjsu9cE8DdaH
3. **x402 payment to Atlas**, fee sponsored by the store: [a3a72aa6…](https://ccdexplorer.io/testnet/transaction/a3a72aa6dc06c751988af6bcaf74cce8b6361cd22eab31c7201fa90a733a7a57)
4. **Audit-chain anchor** (`TC1:<head>` RegisterData, matches the run's chain head): [2e79abe6…](https://ccdexplorer.io/testnet/transaction/2e79abe60571fd1c8884de0c93aef2320341156e02fe10d9c7327bd812f3479a)
5. **Refusals, not just the happy path**: the same run's [events](data/runs/full/events.jsonl) and [Accountability Passport](data/runs/full/passport.json) record the refusal (`SELLER_NOT_VERIFIED`) and the reroute (quote drift 7 → 11 CCD). Each refusal run below is anchored too.

## What it does

| Capability | Detail |
|---|---|
| **Owner identity gate** | Concordium ID zero-knowledge proof (18+, nationality not in the sanctions set) against a single-use challenge. The store keeps the proof hash, statement and expiry only |
| **Spending mandate** | Max per purchase, total budget, allowed categories, verified sellers only, no quote increases, human approval above a threshold, expiry and revocation |
| **Buyer agent identity** | Registered in the Agent Registry (CIS-8004) with a *Verified by Concordium* badge, Agent Card hash pinned on chain |
| **Trust router** | Quotes every seller, verifies each one through the registry (never by name), re-confirms the quote before paying, refuses or reroutes |
| **Policy firewall** | `tc-policy/1.0.0` with stable reason codes (`SELLER_NOT_VERIFIED`, `QUOTE_INCREASED`, `OVER_TOTAL_BUDGET`, …), one audit event per decision |
| **x402 payment** | Challenge binds recipient, amount, asset, purchase id and quote expiry, with idempotency. The store sponsors the fee, so the agent pays no gas |
| **Accountability Passport** | Hash-chained audit log (canonical JSON, SHA-256), a passport per purchase, the head anchored with `RegisterData` and read back |
| **Seller reputation** | A pure, deterministic score from audited outcomes only. No reviews, no LLM |
| **Mandated payouts** | The same trust layer in the other direction: an employer agent pays verified recipients under per-recipient and batch caps ([docs/payroll.md](docs/payroll.md)) |

## How it works

```mermaid
flowchart TB
    Owner["Owner"]
    Agent["Buyer agent<br/>(badge JyP9Twictrjsu9cE8DdaH)"]
    Registry["Concordium Agent Registry<br/>CIS-8004 12802.0"]

    subgraph TC["Trusted Checkout"]
        Mandate["Mandate<br/>limits · categories · expiry"]
        Router["Trust router<br/>verify · quote · re-confirm"]
        Policy["Policy firewall<br/>stable reason codes"]
        Audit["Hash-chained audit log<br/>Accountability Passport"]
    end

    Store["Live store (Atlas eSIM)<br/>identity gate · x402 paywall"]
    Sellers["Sellers<br/>Atlas · CheapSIM · DriftMobile"]
    Chain["Concordium testnet"]

    Owner -->|"ID zero-knowledge proof"| Store
    Owner -->|"signs"| Mandate
    Agent --> Router
    Router -->|"check-badge, every seller"| Registry
    Router -->|"quote + re-confirm"| Sellers
    Router --> Policy
    Mandate --> Policy
    Policy -->|"allowed"| Store
    Store -->|"HTTP 402, sponsored settle"| Chain
    Policy --> Audit
    Store -->|"receipt hash"| Audit
    Audit -->|"RegisterData TC1:head, read back"| Chain
```

1. **Verified.** The buyer agent and every seller are checked against the live Agent Registry. A seller without a badge is refused.
2. **Blocked.** Each offer runs through the mandate and the policy firewall. CheapSIM is cheapest (5 CCD) but has no badge.
3. **Rerouted.** DriftMobile quotes 7 CCD and asks 11 at confirmation, so the agent drops it for the cheapest seller that passes every rule.
4. **Paid.** Atlas eSIM is our live store. It checks the owner's grant before it shows a price, answers HTTP 402 and settles the x402 transfer on testnet with the fee sponsored.
5. **Proven.** Every step is a hash-chained event. The passport names the chain head, which is anchored on Concordium and read back.

The purchase is a conditional settlement workflow (`requested → approved → payment_pending → paid → delivered → completed`, plus blocked, payment_failed, delivery_failed, refund_pending, refunded). It is not escrow: funds are not held by code.

### Trust boundaries

| Boundary | Rule |
|---|---|
| **Owner identity** | Proved once with a Concordium ID presentation against a single-use challenge, verified by the store against testnet. Attributes are never stored or logged. |
| **Grant** | One badge, bound to that badge's current on-chain owner, the paying wallet and the exact eligibility policy (by SHA-256), valid 24 h. |
| **Sellers** | Verified through the registry by badge, with the Agent Card's served bytes hashed against the on-chain pin. Names are never trusted. |
| **Payment** | Recipient and amount are checked against the challenge before signing. Payments from a wallet the grant does not name are rejected. |
| **Evidence** | Nothing is reported as on-chain unless it was read back from the chain. Offline runs label every integration SIMULATED. |
| **Failure** | Registry or node errors fail closed: sellers are marked unverified and no money moves. A failed anchor never hides a payment. |

Full model, including what is on chain, off chain, simulated or roadmap: [docs/architecture.md](docs/architecture.md).

## Real vs simulated

| Integration | Status | Evidence |
|---|---|---|
| Buyer agent registered (CIS-8004 `12802.0`), badge `JyP9Twictrjsu9cE8DdaH` | **REAL** | [register tx](https://ccdexplorer.io/testnet/transaction/04076fc3a85bc0b1033e1fd716a208d7835caac7fd0f138f0af7c277e0ff215a), [card URI + hash tx](https://ccdexplorer.io/testnet/transaction/6dabed2821026f4bd603be49bb007c290d2b6bd9ee49bc1110833f02a0d9ff94) |
| Live badge check of the buyer during a run | **REAL** with `REGISTRY_MODE=real`, offline runs say SIMULATED | hosted Agent Registry `check-badge` |
| Seller verification for Atlas, DriftMobile and CheapSIM | **REAL** with `REGISTRY_MODE=real`, offline runs use a local fixture labelled SIMULATED | Atlas eSIM: token 2172, badge `JyP9WE9tbz6BJFMdnp7z7`, [register](https://ccdexplorer.io/testnet/transaction/1ee9c864b011ad1d3e57997a1ffab1fa19c1c13a191e0d0cc01845ce3f63a585), [card pinned](https://ccdexplorer.io/testnet/transaction/c88fb7fa0fe0334356be8ea33279e9739cd40ea17764f7391cbaae04e57c8250). DriftMobile: token 2173, badge `JyP9WFFNY1b78NbRdPDRh`, [register](https://ccdexplorer.io/testnet/transaction/0297ecc38d392f804bfeecb88603cec6e3450de9aa4ca97b67d0b9a59ff628fb), [card pinned](https://ccdexplorer.io/testnet/transaction/64f0ad4aa18a5f731d367ae5a0b4d4be55481e7dc2298c83a14a343cece96ad9). CheapSIM is unregistered on purpose |
| Concordium ID proof enforced by the store | **REAL** | proof verified against testnet, store keeps hash and expiry only |
| x402 payment to Atlas eSIM, fee sponsored | **REAL** with `SETTLEMENT_MODE=real` | [v1](https://ccdexplorer.io/testnet/transaction/d396c8b4ec78d0d6ffd46bf55b566102191141e39f60a2b848d71a1cb5c5ee75), [v2](https://ccdexplorer.io/testnet/transaction/c453a7c4f87e7019d720844fe1c6d167662014ceb819045fe13c1399846d6c54), [v3, live seller checks](https://ccdexplorer.io/testnet/transaction/a3a72aa6dc06c751988af6bcaf74cce8b6361cd22eab31c7201fa90a733a7a57) |
| Audit-chain anchor (`RegisterData`) | **REAL** with `ANCHOR_MODE=real` | [v2](https://ccdexplorer.io/testnet/transaction/bf7d1e10cc7ae3751258603a1b37d01033986576a08e4c324ad79dfd0e047ace), [v3](https://ccdexplorer.io/testnet/transaction/2e79abe60571fd1c8884de0c93aef2320341156e02fe10d9c7327bd812f3479a) |
| eSIM delivery | **REAL** receipt from the live store with a real payment, **SIMULATED** offline | the code is a testnet mock code, stored as a hash only |
| Mandated payouts: CCD transfers, read back | **REAL** with `PAYOUT_MODE=real`, SIMULATED offline | `npm run demo:payroll` |
| Payout recipient proofs | **SIMULATED** in the demo (fixtures) | `PresentationRecipientVerifier` verifies real Concordium ID presentations |
| Payment asset | CCD on testnet | the same x402 code supports PLTs such as USDR and EURR |

## Evidence

Every scenario below ran with `REGISTRY_MODE=real SETTLEMENT_MODE=real ANCHOR_MODE=real` on 9 Dec 2026.
Each anchor was read back and decodes to `TC1:<that run's chain head>`. `npm run audit:verify` recomputes
any run's chain, and `npm run submission:verify -- --online` reads every linked transaction back (17 links).

| Scenario | What happened | Payment | Anchor |
|---|---|---|---|
| **Full** | CheapSIM refused (no badge), DriftMobile 7 → 11 CCD rejected, Atlas paid 8 CCD | [a3a72aa6…](https://ccdexplorer.io/testnet/transaction/a3a72aa6dc06c751988af6bcaf74cce8b6361cd22eab31c7201fa90a733a7a57) | [2e79abe6…](https://ccdexplorer.io/testnet/transaction/2e79abe60571fd1c8884de0c93aef2320341156e02fe10d9c7327bd812f3479a) |
| **Happy** | Atlas only, verified and paid | [f98ab537…](https://ccdexplorer.io/testnet/transaction/f98ab537d3992a88e6f99d2c0837f8cc52ae5dacda7942bb661d646f81ff0942) | [1927c160…](https://ccdexplorer.io/testnet/transaction/1927c1604bb450b0ccb4cdee8044199064e20c6f3e94242d7635aab8dd2e0545) |
| **Unverified** | CheapSIM only, refused live (`SELLER_NOT_VERIFIED`) | none | [2b5386dd…](https://ccdexplorer.io/testnet/transaction/2b5386dd5c5671b707dda54451f0d85d1ddf42595a4ad9b2b7725cfa7dd86205) |
| **Over budget** | Atlas and DriftMobile verified, then blocked (`OVER_TOTAL_BUDGET`) | none | [12a7d440…](https://ccdexplorer.io/testnet/transaction/12a7d440b0261a90f961c289d70eac997bda082a6e2a600769f456ef5b355f36) |
| **Quote drift** | DriftMobile rejected (`QUOTE_INCREASED`), rerouted to Atlas (earlier run, offline seller check) | [a4fd5fbe…](https://ccdexplorer.io/testnet/transaction/a4fd5fbe72deb9e97cdd35fe602cd9f365005b2ce2bbe3d9ba83a557f2ae6d33) | [bcf4edd8…](https://ccdexplorer.io/testnet/transaction/bcf4edd8f5d99d7c7dc89aea7fe4af99f646521d7896a780f7afd9fbaaac3e64) |

Run files for each are in [data/runs/](data/runs). Two earlier runs that day paid 8 CCD and then crashed
on a testnet node error before writing a passport (`119c6768…`, `5ffb52e9…`). Both payments are in the
ledger. The anchor step now retries transient node errors and a failed anchor no longer crashes a paid run.

## Safety

| Guard | Value |
|---|---|
| Max per purchase (demo mandate) | 20 CCD |
| Total budget (demo mandate) | 50 CCD, counted from real payments since the mandate was issued |
| Human approval | above 15 CCD (`HUMAN_APPROVE=yes`) |
| Store cap per agent badge | 100 CCD in any rolling 24 h |
| Eligibility grant | 24 h, one badge, one paying wallet, single-use challenge |
| Price changes | refused after the quote (`QUOTE_INCREASED`) |
| Personal data | none at rest: proof hash, statement and expiry only |
| Keys | never in the repo, never logged. `npm run lint` guards against key logging and float money |

## Run it

Node 22 and pnpm 9 (`corepack enable`). Every script also runs as `npm run <name>`.

```bash
pnpm install
npm run build              # typecheck the whole workspace
npm run lint               # tsc + guard against float money and key logging
npm test                   # all packages (583 tests)
npm run demo               # full scenario: Verified. Blocked. Rerouted. Paid. Proven.
npm run demo:happy         # Atlas only, paid
npm run demo:unverified    # CheapSIM only, refused, nothing paid
npm run demo:quote-drift   # DriftMobile drifts 7 → 11, rerouted to Atlas
npm run demo:over-budget   # budget used up, everything refused
npm run demo:solana        # Solana rail: SAS attestation, Ed25519 mandate, Wallet Guardrail SDK, Blink approval, Memo anchor
npm run demo:payroll       # mandated payouts: 2 paid, 4 blocked with reasons, Payout Passport
npm run audit:verify       # verify data/runs/latest chain and passport
npm run audit:tamper-test  # edit an old event in a copy: detected
npm run dashboard          # http://localhost:4000 shows the latest run
npm run submission:verify  # docs, runs, no secrets, explorer links (add -- --online to read txs back)
```

### Scheduled testnet transaction bot

The deterministic transaction bot rotates through eligible eSIM, top-up and gift-card products so
scheduled runs exercise different transaction amounts without giving an LLM signing authority. It is
Concordium-testnet-only, pins the configured store account and exact catalogue price before signing,
checks the owner's eligibility grant, permits one purchase per run, and enforces a fail-closed rolling
budget by reconciling private local attempt state with the store's authoritative spend log.

```bash
npm run bot:plan            # fetch catalogue and show the next transaction; never signs
TX_BOT_ENABLED=yes npm run bot:run  # execute one testnet purchase
```

Required configuration: `STORE_URL`, `STORE_PAY_TO`, `AGENT_BADGE`, the agent wallet/key, and
`X402_ASSET=CCD`. The bot rejects other assets or decimal settings. Limits default to
`TX_BOT_MAX_PER_TX=25` and `TX_BOT_24H_BUDGET=50` CCD and may only be lowered.
An invalid, mismatched, near-expiry, or expired eligibility grant signs nothing. Ambiguous network
failures keep the attempt unresolved rather than risking a duplicate payment; state writes are fsynced
and protected by an integrity marker so deletion or rollback fails closed.

<details>
<summary>More scripts</summary>

```bash
npm run audit:anchor       # anchor the latest chain head (SIMULATED unless ANCHOR_MODE=real)
npm run card:verify        # validate Agent Cards, print canonical and hosted-bytes hashes
npm run register:dry-run   # CIS-8004 registration payload for a seller card, nothing sent
npm run register-seller -- --seller=atlas-esim --dry-run   # register a demo seller (drop --dry-run to send; SELLER_OWNER_WALLET)
```

</details>

### Real testnet mode

On a machine holding the testnet key exports (never commit them):

```bash
REGISTRY_MODE=real \
SETTLEMENT_MODE=real STORE_URL=https://trusted-checkout-store.vercel.app AGENT_BADGE=JyP9Twictrjsu9cE8DdaH AGENT_WALLET=./agent.export \
ANCHOR_MODE=real ANCHOR_WALLET=./owner.export \
npm run demo
npm run audit:verify && npm run submission:verify -- --online
```

The store only sells to the badge if its on-chain owner holds a fresh grant: prove at
`https://trusted-checkout-store.vercel.app/?badge=JyP9Twictrjsu9cE8DdaH` first. Setup (accounts, deploy,
registration): [docs/RUNBOOK.md](docs/RUNBOOK.md). Environment variables: [.env.example](.env.example)
(`REGISTRY_MODE`, `SETTLEMENT_MODE`, `ANCHOR_MODE`, `STORE_URL`, `AGENT_BADGE`, `AGENT_WALLET`,
`ANCHOR_WALLET`, `CONCORDIUM_NODE_URL`, `HUMAN_APPROVE`).

The public testnet throttles quick repeated runs (registry `429`, node `502`). Checks then fail closed and
no money moves: leave a few minutes between real runs.

## Honest limits

> What is real, what is simulated, and what is not built yet.

- Testnet only. The eSIM codes are testnet mock codes and cannot be redeemed.
- The two registered demo sellers are owned by the store's account (one operator). On mainnet each seller registers its own agent.
- Settlement is a conditional workflow, not escrow. A refund after a failed delivery is manual.
- Payment uses CCD on testnet. A PLT stablecoin is the production asset.
- The quote-drift run predates the seller registrations, so its seller check is the offline fixture.
- Payout recipient proofs in the payroll demo are fixtures.

## Record keeping (EU AI Act Article 12)

Automatic, tamper-evident event logs, an Accountability Passport per purchase, the chain head anchored on
testnet, and a lawful route from agent to accountable owner (badge → on-chain owner account → Concordium
ID, disclosed only through Concordium's Identity Disclosure Process on court order). No personal data in
logs. Details: [docs/eu-ai-act-article-12.md](docs/eu-ai-act-article-12.md).

## Built with Spec Kit

One spec, branch and PR per feature, built with [GitHub Spec Kit](https://github.github.io/spec-kit/)
under a written [constitution](.specify/memory/constitution.md) (v1.2.0, nine principles).

| Spec | Feature |
|---|---|
| [001](specs/001-trusted-checkout) | v1 store: identity gate, x402 paywall with sponsored fees, Agent Registry registration |
| [002](specs/002-mandated-checkout) | Mandated checkout: mandate, trust router, policy firewall, settlement workflow, audit chain, passport, anchor, reputation, payouts |
| [003](specs/003-wallet-guardrail) | Multi-wallet guardrail & Solana rail: Ed25519 signed mandates, `@trusted-checkout/wallet-sdk`, Phantom/Solflare Wallet Standard + Blinks, Solana Attestation Service (SAS), `@x402/svm`, SPL Memo anchor |

Later PRs added the security audit fixes, the agent-wallet binding, anchored refusal runs, live seller
registration and verification, and the anchor retry.

## Architecture

TypeScript ESM monorepo (pnpm workspaces, vitest):

```
packages/mandates        mandate schema, validation, Ed25519 signing/revocation, hash, expiry
packages/policy-engine   policy firewall: stable codes and reasons, signature & limit checks
packages/trust-router    discovery, verification, quote drift, refuse/reroute, demo sellers
packages/settlement      bound x402 challenge, idempotency, Concordium & Solana x402 adapters, RegisterData & SPL Memo anchors
packages/fulfillment     purchase state machine, delivery adapters
packages/audit-passport  hash-chained audit log, tamper detection, Accountability Passport
packages/reputation      deterministic seller reputation from audited outcomes
packages/registry        Agent Registry: badge check, seller verifier, Agent Cards, MCP client
packages/identity        Concordium ID ZK verifier, Solana Attestation Service (SAS) verifier, cross-chain binding
packages/wallet-sdk      browser/extension-safe Wallet Guardrail SDK (`evaluateAgentCheckout`, WebCrypto passport verifier)
packages/wallet-solana   Phantom/Solflare Wallet Standard connector & Solana Actions / Blinks approval handler
packages/payments        x402 Concordium paywall and sponsored facilitator
packages/payroll         mandated payouts and the Payout Passport
packages/spend-log       store database: challenges, grants, orders, spend log
apps/store-api           the live store (Atlas eSIM): gates, x402 paywall, proof page
apps/agent               Mastra shopping agent with Agent Registry MCP tools
apps/demo                checkout orchestrator and scenarios
apps/dashboard           run dashboard (static page, recomputes the chain in the browser)
apps/site                project site, tutorial, FAQ and slide deck
data/                    mandate, Agent Cards, local registry fixture, demo runs
specs/                   Spec Kit specs 001, 002, and 003
```

| Layer | Technology |
|---|---|
| Chain | Concordium testnet, `@concordium/web-sdk`, CIS-8004 Agent Registry `12802.0` |
| Identity | Concordium ID zero-knowledge presentations |
| Payments | x402 Concordium scheme, sponsored transactions |
| Agent | Mastra, hosted Agent Registry MCP server |
| Store and site | Express on Vercel, Vite and React on Vercel |
| CI | GitHub Actions pinned to commit SHAs, lint, tests and site build on every PR |

Contributor rules: [CLAUDE.md](CLAUDE.md) and the [constitution](.specify/memory/constitution.md). Mainnet
plan (key custody, abuse controls, audits, retention, onboarding, business model): [docs/mainnet-plan.md](docs/mainnet-plan.md).

## Links

- Site: https://trusted-checkout.hfsp.cloud · Deck: https://trusted-checkout.hfsp.cloud/slides
- Live store (testnet): https://trusted-checkout-store.vercel.app · Dashboard: https://trusted-checkout-store.vercel.app/dashboard/
- Agent Registry (testnet): https://testnet-agent-registry.concordium.com/dashboard, our agent is **#2051** ([screenshot](docs/img/agent-registry-2051.png))
- Demo video: https://youtu.be/lwkvTVJeomE
- License: [MIT](LICENSE). Uses `@concordium/web-sdk`, `@x402/*`, Mastra and the hosted Concordium Agent Registry API and MCP server.
- Contact: info@hfsp.xyz

<div align="center">
<sub>Built by <a href="https://hfsp.xyz">HFSP Labs</a> · verified, blocked, rerouted, paid, proven</sub>
</div>
