# Implementation Plan: Trusted Checkout

**Branch**: `001-trusted-checkout` | **Date**: 2026-12-08 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/001-trusted-checkout/spec.md`

## Summary

A store API sells digital goods only to AI agents that (1) carry a Verified by Concordium badge
resolving to an Active CIS-8004 agent on testnet and (2) have an eligibility grant created from a
zero-knowledge proof that the owner is 18+ and not of a sanctioned nationality. Orders are paid over
x402 in a testnet Protocol-Level Token with the CCD fee sponsored, and every attempt is written to
a per-agent spend log. A Mastra agent performs the purchase end to end.

## Technical Context

**Language/Version**: TypeScript 5, Node.js 22

**Primary Dependencies**: Express (store API), `@x402/concordium` (server, client, facilitator),
`@concordium/web-sdk` (proofs, gRPC, sponsored transactions), Mastra + `@mastra/mcp` (agent),
Next.js + WalletConnect (buyer web), hosted Agent Registry MCP (`agent-registry-mcp.concordium.com`)

**Storage**: SQLite via `better-sqlite3` locally; Vercel deployment uses a hosted SQLite-compatible
store (Turso/libSQL) — decided in M4

**Testing**: Vitest (unit + contract tests on the store API), `pnpm demo` end-to-end script on testnet

**Target Platform**: Vercel (Node serverless functions + Next.js)

**Project Type**: web-service + web app + agent (pnpm monorepo)

**Performance Goals**: demo-scale; one purchase end to end in < 30 s on testnet

**Constraints**: testnet only; no personal data at rest; agent holds no CCD; deadline 2026-12-09 23:59 UTC

**Scale/Scope**: 1 agent, ~10 products, a handful of orders

## Constitution Check

| Principle | Gate | Status |
|-----------|------|--------|
| I. Testnet only, real rails | Registry, badge check and x402 settlement hit testnet; only catalogue/fulfilment mocked | PASS (by design) |
| II. No personal data at rest | Grants store presentation hash + statement + expiry only | PASS |
| III. Gate before price | Badge + grant middleware runs before x402 middleware on `/orders` | PASS |
| IV. Every sale leaves a record | Spend-log append in every branch of the order handler | PASS |
| V. Users never touch gas | Facilitator / sponsor pays fee; agent wallet has 0 CCD in the demo | PASS (depends on R3) |
| VI. Thin slice first | Tasks ordered M0-M5; UI only after the API path works | PASS |

## Project Structure

### Documentation (this feature)

```text
specs/001-trusted-checkout/
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/openapi.yaml
├── checklists/requirements.md
└── tasks.md
```

### Source Code (repository root)

```text
apps/
├── store-api/          # Express app: catalogue, gate middleware, x402 paywall, spend log
│   ├── src/routes/     # catalog.ts, grants.ts, orders.ts, spend.ts
│   ├── src/middleware/ # badge-gate.ts, eligibility-gate.ts, spend-cap.ts
│   └── tests/
├── buyer-web/          # Next.js: connect wallet, answer proof request, view spend log
└── agent/              # Mastra agent: tools (catalog, order+pay), MCP client to Agent Registry
packages/
├── identity/           # proof statement builder + presentation verifier
├── registry/           # Agent Card builder, badge parse/resolve, card hash check
├── payments/           # x402 Concordium config, sponsor service fallback
├── spend-log/          # schema, append, queries
└── shared/             # types, config loader, catalogue seed
agent-card/
└── agent-card.json     # hosted publicly; SHA-256 pinned on chain
scripts/
├── register-agent.ts   # build card -> register -> set URI -> check badge
└── demo.ts             # end-to-end run used for the video
docs/
├── architecture.md
├── path-to-production.md
└── demo-script.md
```

**Structure Decision**: pnpm monorepo so the store, agent and web app share types and the
identity/registry/payments packages; each app deploys to Vercel independently.

## Request flow

1. `POST /grants` — buyer-web posts the verifiable presentation + agent badge → `identity.verify()`
   → grant row (hashes only).
2. `POST /orders` — middleware chain: `badgeGate` (registry.resolve + card hash) → `eligibilityGate`
   (grant lookup) → `spendCap` → `x402Paywall` (`@x402/concordium` server, scheme `exact`) → handler
   (fulfil + log). Every refusal short-circuits with 403 + reason and a log row.
3. Agent: Mastra tools `listCatalog`, `placeOrder` (wraps fetch with the x402 Concordium client,
   which signs a sponsored PLT transfer) and MCP tools from the hosted Agent Registry server.

## Complexity Tracking

None.
