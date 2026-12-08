# Architecture

See `specs/001-trusted-checkout/plan.md` for the component list and request flow.

## Order request pipeline (`POST /orders`)

1. `badgeGate` — parse `X-Agent-Badge`; trusted CIS-8004 contract; `agent_of` status Active; Agent Card SHA-256 == on-chain `metadata_hash`.
2. `eligibilityGate` — unexpired grant for that badge (from a verified ZK presentation).
3. `spendCap` — daily cap per agent.
4. `x402Paywall` — `@x402/concordium`, scheme `exact`, PLT asset; facilitator verifies, sponsors fee, settles.
5. Handler — fulfil (mock `TESTNET-` code) and write the order; after settlement, `onAfterSettle` links the transaction hash (matched by payer + nonce) and appends the allowed spend-log row.

Any refusal returns 403 `{ error: "forbidden", reason }` and writes a refused spend-log row.

## Modes

- `testnet` (default): hosted Agent Registry API, Concordium node gRPC for proof verification, in-process x402 facilitator that sponsors fees with the store's key.
- `MOCK_MODE=1`: the same app with the three chain-facing dependencies simulated (`apps/store-api/src/mock.ts`). `/healthz` reports the mode and the buyer page shows a banner, so a mock run can never be mistaken for testnet.
