# Trusted Checkout

**AI shopping agents buy digital goods only after proving a verified, eligible human stands behind them.**

Built by HFSP Labs for the [Concordium Trusted Agents Hackathon](https://www.encodeclub.com/programmes/concordium-trusted-agents-hackathon) (Encode Club, December 2026). Runs on **Concordium testnet**.

> Status: scaffold. Spec, plan and tasks are in [`specs/001-trusted-checkout`](specs/001-trusted-checkout). Implementation follows [`tasks.md`](specs/001-trusted-checkout/tasks.md).

## What it does

An agent wants to buy a gift card, a mobile top-up or an eSIM. Before the store even shows it a price:

1. **Who is the agent?** It must carry a *Verified by Concordium* badge that resolves to an Active agent in the Concordium **Agent Registry** (CIS-8004), with an ERC-8004-format Agent Card whose hash matches the one pinned on chain.
2. **Is its owner allowed to buy?** The owner has proven once, with a **Concordium ID zero-knowledge proof**, that they are 18+ and not a national of a sanctioned country. The store keeps only a proof hash and an expiry, never the attributes.
3. **Pay without gas.** The store answers HTTP 402; the agent pays in a Protocol-Level Token over **x402 on Concordium**, and the transaction fee is **sponsored**.
4. **Leave a record.** Every attempt, allowed or refused, lands in a per-agent **spend log** (EU AI Act Art. 12 style record keeping), and the PLT transfer memo links the chain to the log.

## Concordium components used

| Component | Where |
|---|---|
| Concordium ID / ZK proofs (Verify & Access pattern) | `packages/identity`, `apps/buyer-web`, `POST /grants` |
| Agent Registry (CIS-8004) + Verified by Concordium badge | `packages/registry`, `scripts/register-agent.ts`, badge gate |
| Agent Registry MCP server | `apps/agent` (Mastra MCP client) |
| x402 payments (`@x402/concordium`) | `packages/payments`, `POST /orders`, agent `placeOrder` tool |
| Protocol-Level Tokens + sponsored transactions | payment asset; facilitator/sponsor pays the CCD fee |

## Architecture

```
Owner wallet --ZK proof--> Buyer web --grant--> Store API <--POST /orders-- Shopping agent (Mastra)
                                                   |   \--badge check--> Agent Registry (CIS-8004, testnet)
                                                   |
                                             x402 payment
                                                   v
                                          x402 facilitator --settles (sponsored PLT transfer)--> Concordium testnet
```

Details: [`specs/001-trusted-checkout/plan.md`](specs/001-trusted-checkout/plan.md) and [`docs/architecture.md`](docs/architecture.md).

## Repo layout

```
apps/store-api     Express: catalogue, gates, x402 paywall, spend log
apps/agent         Mastra shopping agent + Agent Registry MCP
apps/buyer-web     Next.js: prove eligibility, view spend log
packages/*         identity, registry, payments, spend-log, shared
specs/             GitHub Spec Kit: constitution, spec, plan, tasks
```

## Run it

See [`quickstart.md`](specs/001-trusted-checkout/quickstart.md).

## Submission links

- Demo video: _TBD_
- CCDExplorer (agent / payment): _TBD_
- Path to production: [`docs/path-to-production.md`](docs/path-to-production.md)

## Spec-driven development

This repo uses [GitHub Spec Kit](https://github.github.io/spec-kit/). The project constitution is in [`.specify/memory/constitution.md`](.specify/memory/constitution.md).

## License

MIT
