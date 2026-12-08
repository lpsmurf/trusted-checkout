# Feature Specification: Trusted Checkout

**Feature Branch**: `001-trusted-checkout`

**Created**: 2026-12-08

**Status**: Draft

**Input**: User description: "Trusted Checkout lets AI shopping agents buy from the HFSP Labs store (gift cards, mobile top-ups, eSIMs) only after they prove, with a Concordium identity badge, that the buyer is a verified adult from a non-sanctioned country, without revealing who that buyer is. Each agent registers in the Concordium Agent Registry with an ERC-8004 agent card and pays over x402 on Concordium testnet, with fees sponsored. The store keeps a spend log for each agent."

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Verified agent buys an eSIM and pays without gas (Priority: P1)

An agent owner has a registered agent (with a Verified by Concordium badge) and has already proven
eligibility. The owner tells the agent "buy a 5 GB Europe eSIM under 10 EUR". The agent browses the
catalogue, places the order, receives an HTTP 402 payment requirement, pays in a testnet PLT via
x402 with the fee sponsored, and receives the eSIM activation code.

**Why this priority**: This is the core flow judges score ("it works: a clear end-to-end demo") and
it exercises identity, Agent Registry and payments together.

**Independent Test**: Run `pnpm demo` against testnet with a pre-registered agent and a seeded
eligibility grant; it ends with a 200 response, a code, and a transaction visible on CCDExplorer.

**Acceptance Scenarios**:

1. **Given** an Active registered agent with a valid grant, **When** it calls `POST /orders` for an
   in-stock product, **Then** the store answers 402 with x402 requirements for Concordium testnet.
2. **Given** a 402 response, **When** the agent retries with a valid sponsored PLT payment payload,
   **Then** the facilitator settles, the store returns 200 with a fulfilment code, and the agent's
   CCD balance is unchanged.
3. **Given** a settled order, **When** anyone opens the transaction hash on CCDExplorer, **Then** the
   PLT transfer is visible, and its transaction hash is the one in the spend log.

---

### User Story 2 - Owner proves eligibility once, privately (Priority: P1)

The agent owner opens the buyer web page, connects their Concordium wallet, and answers a
zero-knowledge proof request: date of birth at least 18 years ago AND nationality not in the
store's sanctions set. The store verifies the presentation and issues an eligibility grant bound to
the owner's agent badge, valid for 24 hours. No attributes are revealed or stored.

**Why this priority**: The identity gate is the project's differentiator and a required "meaningful
use" of Concordium ID.

**Independent Test**: Submit a presentation to `POST /grants`; verify a grant is returned and the
database contains only hashes, statement and expiry.

**Acceptance Scenarios**:

1. **Given** an owner with a testnet identity aged 18+, non-sanctioned nationality, **When** they
   approve the proof request, **Then** the store returns a grant with an expiry and the agent's badge.
2. **Given** a presentation that fails verification (wrong challenge, expired, statement not met),
   **When** submitted, **Then** the store returns 403 and creates no grant.
3. **Given** a stored grant, **When** the database is inspected, **Then** no date of birth,
   nationality or name is present.

---

### User Story 3 - Unverified or ineligible agents are refused before seeing a price (Priority: P2)

An agent without a badge, with a revoked/inactive badge, with a tampered Agent Card, or without a
valid grant tries to order. The store refuses with 403 and a machine-readable reason, and logs the
refusal.

**Why this priority**: Shows the gate actually protects the merchant; short clip in the demo video.

**Independent Test**: Call `POST /orders` with each failure condition and assert the reason code.

**Acceptance Scenarios**:

1. **Given** no `X-Agent-Badge` header, **When** ordering, **Then** 403 `badge_missing`.
2. **Given** a badge whose card hash mismatches, **When** ordering, **Then** 403 `card_hash_mismatch`.
3. **Given** a badge with no unexpired grant, **When** ordering, **Then** 403 `eligibility_missing`.

---

### User Story 4 - Per-agent spend log and spend cap (Priority: P2)

The store keeps an append-only spend log per agent and enforces a per-agent daily spend cap. The
owner can view the log for their agent in the buyer web page.

**Why this priority**: Accountability is one of the hackathon's four pillars (EU AI Act Art. 12).

**Independent Test**: Place two orders, then `GET /agents/{badge}/spend` returns both entries with
tx hashes; a third order over the cap returns 403 `spend_cap_exceeded`.

**Acceptance Scenarios**:

1. **Given** completed and refused orders, **When** the owner opens the spend log, **Then** each
   attempt appears with decision, amount, asset, tx hash (if any) and timestamp.
2. **Given** an agent at its daily cap, **When** it orders again, **Then** 403 `spend_cap_exceeded`.

---

### User Story 5 - Agent registration with Agent Card and badge (Priority: P1, setup)

The operator registers the shopping agent in the Concordium Agent Registry on testnet: builds an
ERC-8004-format Agent Card, hosts it publicly, registers a CIS-8004 token pointing at it with its
SHA-256 pinned, and adds the Verified by Concordium badge extension to the card.

**Why this priority**: Prerequisite for every other story; produces the CCDExplorer link.

**Independent Test**: The hosted badge-check endpoint (or MCP `verify_agent_card`) returns valid for
the agent's badge.

**Acceptance Scenarios**:

1. **Given** a hosted card, **When** registration is submitted, **Then** `agent_of(token_id)` shows
   status Active and the card hash matches.

### Edge Cases

- Grant expires between the 402 and the paid retry: store re-checks the grant on retry and refuses.
- Facilitator unreachable: store returns 502 `payment_unavailable`, logs the attempt, no fulfilment.
- Duplicate payment payload replay: store rejects a payment whose tx hash is already logged.
- Product out of stock after 402: refund is out of scope; store checks stock before issuing 402.
- Owner nationality equals a sanctioned country: proof cannot be produced; UI shows "not eligible".
- Badge for a contract other than the trusted CIS-8004 instance: 403 `untrusted_registry`.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: The store MUST expose a catalogue of digital goods (gift cards, mobile top-ups, eSIMs) with prices in a testnet PLT.
- **FR-002**: The store MUST resolve an agent's Verified by Concordium badge and require: trusted CIS-8004 contract, status Active, Agent Card SHA-256 equal to on-chain `metadata_hash`.
- **FR-003**: The store MUST issue a proof request (age >= 18 via date-of-birth range, nationality not in a configured set) with a fresh challenge, and verify the resulting verifiable presentation.
- **FR-004**: On successful verification the store MUST create an eligibility grant bound to the agent badge, with a 24-hour expiry, storing only the presentation hash and statement.
- **FR-005**: The store MUST refuse orders (403 with reason) unless FR-002 and a valid grant both hold, before returning any price or payment requirement.
- **FR-006**: The store MUST protect `POST /orders` with x402 on Concordium testnet (scheme `exact`, PLT asset) and only fulfil after facilitator settlement.
- **FR-007**: Payment MUST be fee-sponsored so the paying agent needs no CCD.
- **FR-008**: Each spend-log entry MUST carry the settlement transaction hash, linking the chain to the log. (Memo on the transfer dropped: the x402 Concordium client builds the transfer and exposes no memo field.)
- **FR-009**: The store MUST append a spend-log entry for every order attempt and expose `GET /agents/{badge}/spend`.
- **FR-010**: The store MUST enforce a configurable per-agent daily spend cap.
- **FR-011**: The shopping agent MUST be able to take a natural-language request, call the catalogue and order tools, and complete the x402 flow without human input.
- **FR-012**: The agent MUST be registered on testnet with an ERC-8004-format Agent Card including the badge extension.
- **FR-013**: Fulfilment codes MUST be clearly marked as testnet mock codes.

### Key Entities

- **Product**: id, category (gift_card | topup | esim), name, price, asset, stock.
- **AgentRef**: badge string, CIS-8004 contract + token id, owner account, status, card URI, card hash.
- **EligibilityGrant**: id, agent badge, statement satisfied, presentation hash, challenge, created, expires.
- **Order**: id, agent badge, product, amount, asset, status (refused | awaiting_payment | paid | fulfilled), tx hash, fulfilment code.
- **SpendLogEntry**: id, agent badge, order id, decision, reason, amount, asset, tx hash, proof hash, timestamp.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: A judge can follow the full flow (request -> code) in a demo video under 3 minutes.
- **SC-002**: 100% of fulfilled orders have a matching on-chain PLT transfer visible on CCDExplorer.
- **SC-003**: 0 personal identity attributes appear in the store database or logs.
- **SC-004**: Every refusal path in User Story 3 returns its documented reason code.
- **SC-005**: The paying agent's CCD balance is unchanged after a purchase (fees sponsored).

## Assumptions

- The live HFSP store (store.hfsp.cloud) has no public API yet; a mock catalogue in this repo stands in for it.
- Solo builder; deadline 9 Dec 2026 23:59 UTC; Vercel hosting.
- Agent framework: Mastra (TypeScript), using its MCP client for the hosted Agent Registry MCP.
- Any PLT available on testnet is acceptable as the price asset.
- The agent owner and the buyer are the same person for the demo.
- Sanctions set is a static demo list (e.g. ISO codes from a public list), not legal advice.
