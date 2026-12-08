# Architecture

See `specs/001-trusted-checkout/plan.md` for the component list and request flow.

## Order request pipeline (`POST /orders`)

1. `badgeGate` — parse `X-Agent-Badge`; trusted CIS-8004 contract; `agent_of` status Active; Agent Card SHA-256 == on-chain `metadata_hash`.
2. `eligibilityGate` — unexpired grant for that badge (from a verified ZK presentation).
3. `spendCap` — daily cap per agent.
4. `x402Paywall` — `@x402/concordium`, scheme `exact`, PLT asset; facilitator verifies, sponsors fee, settles.
5. Handler — fulfil (mock `TESTNET-` code), write order + spend-log row; memo = SHA-256(order id).

Any refusal returns 403 `{ error: "forbidden", reason }` and writes a refused spend-log row.
