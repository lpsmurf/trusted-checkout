# Research: Mandated Checkout (v2)

Decisions taken 2026-12-09. Builds on `specs/001-trusted-checkout/research.md` (R1-R5).

## D1. Anchor the audit chain head with RegisterData
- **Decision**: submit a testnet `RegisterData` account transaction whose payload is the UTF-8
  string `TC1:<chainHead>` (64 hex chars), then fetch the transaction by hash and check it is
  finalized, successful and carries the same bytes before setting `verifiedOnChain: true`.
- **Rationale**: no contract to write, deploy or audit today; the data is public and timestamped
  by the chain; `TC1:` versions the format.
- **Alternatives**: a CIS-2/custom anchoring contract (more surface, audit needed: mainnet plan);
  pinning via the Agent Registry metadata (wrong semantics, mutates the agent's card hash).

## D2. Atlas eSIM is the live v1 store
- **Decision**: the "verified seller" in the demo is our deployed store
  (https://trusted-checkout-store.vercel.app), wrapped as a `SellerAgent`. Its verification uses the
  hosted Agent Registry check-badge for badge `JyP9Twictrjsu9cE8DdaH` (REAL).
- **Rationale**: one real payment path that is already proven on testnet (v1 txs d396c8b4ec78...,
  1be753b343d5...). No new merchant to stand up.
- **Consequence**: the v1 store gates (badge + eligibility grant) still apply to the buyer agent.

## D3. Local registry fixture for other sellers
- **Decision**: CheapSIM and DriftMobile are deterministic in-process `SellerAgent`s checked by a
  fixture verifier with `mode: "SIMULATED"` and `source: "local registry fixture"`.
- **Rationale**: needed misbehaviour (unverified, quote drift) on demand and offline.
- **Follow-up (P1)**: register them on the testnet registry so verification is REAL for all three.

## D4. Integer minor units
- **Decision**: all `Money.amount` and mandate limits are safe integers in minor units with
  explicit `decimals` (CCD = 6). Validation rejects floats.
- **Rationale**: budget arithmetic and hashes must be exact and reproducible.

## D5. Canonical JSON for hashing
- **Decision**: `canonicalJson` in `packages/shared/src/canonical.ts` (RFC 8785 style: sorted keys,
  no whitespace, no undefined, finite numbers). Each event hash covers `prevHash` and the canonical
  JSON of the event without its `hash` field (exact layout: `packages/audit-passport`); the genesis
  `prevHash` is a fixed constant. Mandate hash = `hashCanonical(mandate)`.
- **Rationale**: same input -> same hash across machines; tamper detection is meaningful.

## D6. Conditional settlement workflow, not escrow
- **Decision**: `packages/fulfillment` is an off-chain state machine. Payment is direct x402 to the
  seller after all checks; `refund_pending`/`refunded` are workflow states that record a refund
  obligation, not funds held by a contract.
- **Rationale**: escrow needs a smart contract, dispute rules and an audit, none of which fit the
  deadline. Pre-settlement checks (verification, mandate, quote re-confirmation, challenge binding)
  remove most of the risk escrow would cover for small digital goods.
- **Roadmap**: escrow contract + disputes (P2, mainnet plan).

## D7. Deterministic routing and reputation
- **Decision**: selection = lowest final price, tie-break `agentId`. Reputation = pure function of
  audited outcomes (no reviews, no LLM).
- **Rationale**: reproducible demo; scores cannot be gamed by text.

## D8. Settlement challenge binding
- **Decision**: the settlement layer derives a challenge from `payTo`, amount, asset, `purchaseId`,
  quote `expiresAt` and `idempotencyKey`; the x402 requirement returned by the store must match
  the approved quote or settlement aborts. A repeated `idempotencyKey` returns `DUPLICATE_REQUEST`.
