# Trusted Checkout

**AI shopping agents buy digital goods only after proving a verified, eligible human stands behind them.**

Built by HFSP Labs for the [Concordium Trusted Agents Hackathon](https://www.encodeclub.com/programmes/concordium-trusted-agents-hackathon) (Encode Club, December 2026). Runs on **Concordium testnet**.

> Status: store, gates, x402 payments, spend log, agent registration and Mastra agent are built and tested (68 tests), deployed at https://trusted-checkout-store.vercel.app, and run end to end on Concordium testnet (links below). The payroll extension is preview-only and is not deployed as a payout executor. Spec, plan and tasks: [`specs/001-trusted-checkout`](specs/001-trusted-checkout).

## What it does

An agent wants to buy a gift card, a mobile top-up or an eSIM. Before the store even shows it a price:

1. **Who is the agent?** It must carry a *Verified by Concordium* badge that resolves to an Active agent in the Concordium **Agent Registry** (CIS-8004), with an ERC-8004-format Agent Card whose hash matches the one pinned on chain.
2. **Is its owner allowed to buy?** The owner has proven once, with a **Concordium ID zero-knowledge proof**, that they are 18+ and not a national of a sanctioned country. The store keeps only a proof hash and an expiry, never the attributes.
3. **Pay without gas.** The store answers HTTP 402; the agent pays in a Protocol-Level Token over **x402 on Concordium**, and the transaction fee is **sponsored**.
4. **Leave a record.** Every attempt, allowed or refused, lands in a per-agent **spend log** (EU AI Act Art. 12 style record keeping), and each allowed row carries the on-chain transaction hash with a CCDExplorer link.

## Concordium components used

| Component | Where |
|---|---|
| Concordium ID / ZK proofs (Verify & Access pattern) | `packages/identity`, `apps/store-api/public/index.html`, `POST /grants` |
| Agent Registry (CIS-8004) + Verified by Concordium badge | `packages/registry`, `scripts/register-agent.ts`, badge gate |
| Agent Registry MCP server | `apps/agent` (Mastra MCP client) |
| x402 payments (`@x402/concordium`) | `packages/payments`, `POST /orders/:productId`, agent `buy_product` tool |
| Protocol-Level Tokens + sponsored transactions | payment asset; facilitator/sponsor pays the CCD fee |

## Architecture

```
Owner wallet --ZK proof--> Buyer page --grant--> Store API <--POST /orders-- Shopping agent (Mastra)
                                                   |   \--badge check--> Agent Registry (CIS-8004, testnet)
                                                   |
                                             x402 payment
                                                   v
                                          x402 facilitator --settles (sponsored PLT transfer)--> Concordium testnet
```

Details: [`specs/001-trusted-checkout/plan.md`](specs/001-trusted-checkout/plan.md) and [`docs/architecture.md`](docs/architecture.md).

## Verified Payroll extension

The repository also includes a planning-only Verified Payroll extension. A registered employer agent can preview a deterministic PLT payout plan from short-lived, privacy-preserving recipient grants; the planner validates Concordium payout accounts, proof hashes, statements, validity windows, optional issuer-backed employment credential references, and amount caps. `POST /payroll/preview` returns `previewOnly: true` and does not persist requests, broadcast transactions, or move funds. Base Concordium identity verifies accounts/attributes but does not by itself prove employment. Payroll is a push-disbursement flow, not x402. See [`docs/payroll.md`](docs/payroll.md).

## Repo layout

```
apps/store-api     Express: catalogue, gates, x402 paywall, spend log, buyer page (public/)
apps/agent         Mastra shopping agent + Agent Registry MCP
scripts/           register-agent, demo (testnet), mock-demo (offline)
packages/*         identity, payroll, registry, payments, spend-log, shared
specs/             GitHub Spec Kit: constitution, spec, plan, tasks
```

## Run it

**Offline, in 30 seconds** (registry, proof and payment simulated; same gates and spend log):

```bash
pnpm install
pnpm mock-demo          # walks through refusals, proof, 402 → payment → code, cap, spend log
pnpm mock-store         # same store on :3001, open http://localhost:3001/?badge=demo-agent
pnpm test               # 68 tests
```

**On Concordium testnet:** follow [`docs/RUNBOOK.md`](docs/RUNBOOK.md) (accounts, deploy, register the agent, prove, buy).

## Submission links

- Demo video: _TBD_
- Live store (testnet): https://trusted-checkout-store.vercel.app
- CCDExplorer, agent registration: [04076fc3a85b…](https://ccdexplorer.io/testnet/transaction/04076fc3a85bc0b1033e1fd716a208d7835caac7fd0f138f0af7c277e0ff215a), Agent Card hash pin: [6dabed282102…](https://ccdexplorer.io/testnet/transaction/6dabed2821026f4bd603be49bb007c290d2b6bd9ee49bc1110833f02a0d9ff94)
- CCDExplorer, sponsored payment (8 CCD, agent paid 0 fee): [d396c8b4ec78…](https://ccdexplorer.io/testnet/transaction/d396c8b4ec78d0d6ffd46bf55b566102191141e39f60a2b848d71a1cb5c5ee75)
- Path to production: [`docs/path-to-production.md`](docs/path-to-production.md)

## Spec-driven development

This repo uses [GitHub Spec Kit](https://github.github.io/spec-kit/). The project constitution is in [`.specify/memory/constitution.md`](.specify/memory/constitution.md).

## License

MIT
