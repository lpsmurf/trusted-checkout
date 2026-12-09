# Feature Specification: Mandated Checkout (v2)

**Feature Branch**: `002-mandated-checkout`

**Created**: 2026-12-09

**Status**: Draft

**Input**: User description: "Trusted Checkout is the trust and authorization layer for autonomous commerce. A verified principal issues a bounded spending mandate; the agent discovers registered sellers, verifies their Concordium credentials, routes around untrusted or misbehaving providers, pays through x402, and produces an auditable Accountability Passport."

**Baseline**: v1 (`specs/001-trusted-checkout`) is live and unchanged: store at
https://trusted-checkout-store.vercel.app, buyer agent registered on the testnet Agent Registry
(CIS-8004 `<12802,0>`, badge `JyP9Twictrjsu9cE8DdaH`), identity gate (Concordium ID ZK proof: 18+
and nationality not sanctioned; store keeps only the proof hash), x402 sponsored payments, spend log.
v2 adds the buyer-side authorization layer on top of it.

## Demo cast

| Seller agent | Verified | Quote | Expected outcome | Mode |
|---|---|---|---|---|
| Atlas eSIM | yes (hosted check-badge) | 8 CCD, stable | selected and paid | REAL when run with keys (Atlas is the live v1 x402 store); SIMULATED otherwise |
| CheapSIM | no | 5 CCD | refused `SELLER_NOT_VERIFIED` | SIMULATED (local fixture) |
| DriftMobile | yes (local registry fixture) | 7 CCD, re-confirms at 11 CCD | refused `QUOTE_INCREASED`, rerouted | SIMULATED (local fixture) |

Demo mandate: asset CCD, `maxPerPurchase` 20 CCD, `totalBudget` 50 CCD, categories `esim` +
`airtime`, `requireVerifiedSeller: true`, `allowQuoteIncrease: false`, `humanApprovalAbove` 15 CCD,
an `expiresAt`, `revoked: false`.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Mandated purchase routed to a trusted seller (Priority: P1)

A verified principal issues the demo mandate to their buyer agent and asks for "Europe eSIM 5 GB".
The agent collects quotes from the three registered sellers, verifies each, refuses CheapSIM
(unverified), detects DriftMobile's price jump at pre-settlement confirmation, and buys from Atlas
at 8 CCD over x402. The run ends in `completed` with an Accountability Passport.

**Why this priority**: It is the whole product in one run and the demo's main path.

**Independent Test**: `npm run demo:happy` exits 0, prints three provider evaluations, selects
Atlas, and writes `run.json` plus a passport whose final state is `completed`.

**Acceptance Scenarios**:

1. **Given** the demo mandate and three sellers, **When** the router evaluates them, **Then**
   CheapSIM is rejected with `SELLER_NOT_VERIFIED`, DriftMobile with `QUOTE_INCREASED` (7 -> 11 CCD),
   and Atlas is selected with code `ALLOWED`.
2. **Given** Atlas is selected, **When** settlement runs in real mode, **Then** the payment is an
   x402 payment to the live store, the tx hash is read back as finalized and successful, and
   `payment.verifiedOnChain` is `true`.
3. **Given** settlement runs without keys, **When** the run completes, **Then** `payment.mode` is
   `SIMULATED`, `txHash` is `null`, and the dashboard shows the SIMULATED label.
4. **Given** a completed run, **When** the passport is generated, **Then** it lists all three
   providers considered, the original and final quote, the mandate hash, policy version, final
   state and event chain head.

---

### User Story 2 - Unverified seller is refused (Priority: P1)

Only CheapSIM can serve the request (or it is cheapest). The mandate requires verified sellers.

**Why this priority**: Shows that price never beats trust, and that registry checks gate payment.

**Independent Test**: `npm run demo:unverified` ends with no payment and a `SELLER_NOT_VERIFIED`
decision in the audit chain.

**Acceptance Scenarios**:

1. **Given** `requireVerifiedSeller: true` and CheapSIM unverified, **When** it quotes 5 CCD,
   **Then** it is rejected with `SELLER_NOT_VERIFIED` even though it is the cheapest.
2. **Given** no verified seller remains, **When** routing finishes, **Then** `selected` is `null`,
   the purchase ends `blocked`, and no payment challenge is signed.

---

### User Story 3 - Quote drift is caught before settlement (Priority: P1)

DriftMobile quotes 7 CCD, then returns 11 CCD when re-confirmed right before payment.

**Why this priority**: Misbehaving providers are the main risk once agents buy on their own.

**Independent Test**: `npm run demo:quote-drift` shows DriftMobile rejected with `QUOTE_INCREASED`
and the run rerouted to the next eligible seller (Atlas).

**Acceptance Scenarios**:

1. **Given** `allowQuoteIncrease: false`, **When** the confirmed quote exceeds the original,
   **Then** the decision is `QUOTE_INCREASED`, both quotes are recorded, and no payment is made to
   DriftMobile.
2. **Given** DriftMobile is rejected, **When** another eligible seller exists, **Then** the router
   selects it by the deterministic rule (lowest final price, tie-break `agentId`).

---

### User Story 4 - Mandate limits block a purchase (Priority: P1)

The request would exceed the mandate's remaining budget.

**Why this priority**: The mandate is the authority (Principle VII); limits must hold.

**Independent Test**: `npm run demo:over-budget` ends `blocked` with `OVER_TOTAL_BUDGET` and no
payment.

**Acceptance Scenarios**:

1. **Given** prior audited spend leaves less than the cheapest eligible quote in `totalBudget`,
   **When** a purchase is evaluated, **Then** it is refused with `OVER_TOTAL_BUDGET`.
2. **Given** a quote above `maxPerPurchase`, **When** evaluated, **Then** `OVER_PER_PURCHASE_LIMIT`.
3. **Given** a quote above `humanApprovalAbove` but within limits, **When** evaluated, **Then**
   the decision has `escalate: true`, code `HUMAN_APPROVAL_REQUIRED`, and no payment occurs until
   approval.
4. **Given** an expired or revoked mandate, **When** any purchase is evaluated, **Then**
   `MANDATE_EXPIRED` or `MANDATE_REVOKED`.

---

### User Story 5 - Verifiable Accountability Passport (Priority: P1)

An auditor (or judge) receives the passport and the event log and checks them.

**Why this priority**: Accountability is what makes delegated spending acceptable.

**Independent Test**: `npm run audit:verify` passes on an untouched run; `npm run audit:tamper-test`
edits one event and reports the first broken index.

**Acceptance Scenarios**:

1. **Given** a run's event list, **When** re-hashed, **Then** the head equals the passport's
   `eventChainHead` and `eventCount` matches.
2. **Given** one altered event, **When** verified, **Then** verification fails at that event.
3. **Given** real anchor mode, **When** `audit:anchor` runs, **Then** a RegisterData transaction
   with payload `TC1:<head>` is submitted, read back from chain, and `anchor.verifiedOnChain` is
   `true`.

---

### User Story 6 - Judge dashboard (Priority: P2)

A static page reads `run.json` and shows providers, decisions, state timeline, passport and
REAL/SIMULATED labels per integration, with CCDExplorer links for real hashes only.

**Independent Test**: `npm run dashboard` serves the page; every integration row has a mode label.

**Acceptance Scenarios**:

1. **Given** a run with a simulated settlement, **When** viewed, **Then** no explorer link is shown
   for the payment and the row is labelled SIMULATED.

---

### User Story 7 - Seller reputation from audited outcomes (Priority: P2)

Each seller gets a deterministic 0-100 score computed only from audited outcomes.

**Independent Test**: unit tests on fixed outcome lists give fixed scores and explanations.

**Acceptance Scenarios**:

1. **Given** DriftMobile's `quote_drift` outcome, **When** scored, **Then** its score drops and the
   explanation names the drift event. No reviews or model output are inputs.

---

### Edge Cases

- Same `idempotencyKey` submitted twice: second attempt refused with `DUPLICATE_REQUEST`, no
  second payment.
- Quote expires between selection and settlement: `QUOTE_EXPIRED`, reroute or block.
- Quote asset differs from mandate asset: `ASSET_MISMATCH`.
- Category outside `allowedCategories` (e.g. `gift_card`): `CATEGORY_NOT_ALLOWED`.
- Malformed mandate (non-integer amounts, `maxPerPurchase > totalBudget`, missing expiry):
  `MANDATE_INVALID`.
- Hosted check-badge unreachable: seller treated as unverified, issue recorded; never assumed valid.
- Settlement returns a hash that cannot be read back: `payment_failed`, `verifiedOnChain: false`.
- Payment ok but delivery fails: `delivery_failed` -> `refund_pending` (refund is a workflow state,
  not an on-chain escrow).
- Two sellers tie on price: lower `agentId` (string compare) wins.
- Mandate revoked mid-run: checked again immediately before settlement.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: System MUST represent a mandate per `Mandate` in `packages/shared/src/commerce.ts`,
  with all money as integer minor units.
- **FR-002**: System MUST validate mandates (integers, limits consistent, expiry present, asset and
  decimals set) and compute a mandate hash over canonical JSON.
- **FR-003**: System MUST support mandate revocation and check revocation and expiry at evaluation
  and again immediately before settlement.
- **FR-004**: Policy engine MUST return a `PolicyDecision` with a stable `PolicyCode`, a reason and
  `policyVersion` for every evaluation, and MUST append each decision to the audit chain.
- **FR-005**: Policy engine MUST enforce: category, per-purchase limit, total budget (including
  audited prior spend), verified seller, quote increase, quote expiry, asset match, human approval
  threshold, duplicate request.
- **FR-006**: Trust router MUST collect quotes from all candidate sellers, verify each through a
  `SellerVerifier`, re-confirm the chosen quote before settlement, and reroute on rejection.
- **FR-007**: Trust router MUST select deterministically: lowest final price, tie-break `agentId`.
- **FR-008**: Policy code MUST NOT decide verification itself; it consumes `SellerVerification`.
- **FR-009**: Registry verifier MUST offer a hosted Agent Registry check-badge implementation
  (REAL) and a local registry fixture (SIMULATED).
- **FR-010**: Settlement challenge MUST bind `payTo`, amount, asset, `purchaseId`, quote expiry and
  an idempotency key; settlement MUST refuse if any differ from the approved quote.
- **FR-011**: `X402StoreSettlement` MUST pay the live store over x402 and set `verifiedOnChain`
  only after reading the tx back as finalized and successful. `SimulatedSettlement` MUST return
  `txHash: null`.
- **FR-012**: Fulfillment MUST implement the state machine `requested -> approved ->
  payment_pending -> paid -> delivered -> completed` with `blocked`, `payment_failed`,
  `delivery_failed`, `refund_pending`, `refunded`; illegal transitions MUST throw. Each transition
  MUST be audited.
- **FR-013**: Audit chain MUST hash canonical-JSON events with `prevHash` linking, verify the full
  chain, and report the first broken index on tamper.
- **FR-014**: System MUST emit an `AccountabilityPassport` per purchase as defined in commerce.ts.
- **FR-015**: Anchor MUST submit a RegisterData transaction with payload `TC1:<chainHead>` and read
  it back before reporting `verifiedOnChain: true`; simulated anchor returns `txHash: null`.
- **FR-016**: Reputation MUST be a pure deterministic function of audited `ReputationOutcome`s.
- **FR-017**: Demo MUST provide scenarios happy, unverified, quote-drift, over-budget, and write a
  `run.json` the dashboard reads.
- **FR-018**: Every integration result MUST carry `IntegrationMode`; dashboard and README MUST show
  it.
- **FR-019**: No identity attribute MAY appear in mandates, audit events, passports or chain data;
  only `principalRef`, statement and proof hash.
- **FR-020**: All time-dependent code MUST take an injected `Clock` so tests are deterministic.

### Key Entities *(include if feature involves data)*

See [data-model.md](./data-model.md): Mandate, PolicyDecision, SellerAgent, SellerVerification,
Quote, ProviderEvaluation, RouteResult, PurchaseRequest, SettlementResult, PurchaseState,
AuditEvent, AnchorResult, AccountabilityPassport, ReputationOutcome, ReputationScore.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: All four demo scenarios run offline from a clean clone in under 60 seconds total.
- **SC-002**: Each policy code reachable from the demo has at least one unit test; `pnpm test`
  passes with the 43 v1 tests still green.
- **SC-003**: In real mode, one Atlas purchase and one anchor transaction are visible on
  CCDExplorer testnet and both are read back by the code (`verifiedOnChain: true`).
- **SC-004**: Altering any single audit event is detected in 100% of tamper-test runs.
- **SC-005**: Re-running a scenario with the same clock and inputs yields identical routing,
  decisions and reputation scores.
- **SC-006**: A judge can tell, for every integration on the dashboard, whether it was REAL or
  SIMULATED without reading code.

## Assumptions

- Asset for the demo is testnet CCD (6 decimals); 8 CCD = 8,000,000 minor units.
- Atlas eSIM is the live v1 store; its seller card is backed by our registered badge.
- CheapSIM and DriftMobile are local deterministic fixtures for v2; registering them on the real
  registry is P1 work.
- Principal verification reuses the v1 Concordium ID proof; the mandate stores only its hash.
- Human approval is represented as an escalation decision; a full approval UI is out of scope.
- Escrow, disputes, natural-language mandates, credit lines, delegation chains, cross-chain
  settlement, global reputation and a merchant SDK are roadmap (tasks P2).
