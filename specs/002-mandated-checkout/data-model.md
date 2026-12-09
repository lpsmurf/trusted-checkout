# Data Model: Mandated Checkout (v2)

Source of truth: `packages/shared/src/commerce.ts`. This file explains the entities; if they
disagree, the code wins and this file is updated. All money is integer minor units.

## Money
`{ amount, asset, decimals }`. `amount` is a safe integer. CCD and USDR use 6 decimals, EUR 2.

## Mandate
Issued by a verified principal to one buyer agent.

| Field | Notes |
|---|---|
| `id`, `version: 1` | |
| `principalRef` | non-PII reference, e.g. `ccd-account:<addr>` or a proof hash |
| `principalVerification` | `{ method: "concordium-id-zk" \| "none", statement, proofHash, mode }` |
| `buyerAgentId` | buyer agent the mandate is bound to |
| `asset`, `decimals` | single asset per mandate |
| `maxPerPurchase`, `totalBudget`, `humanApprovalAbove` | minor units |
| `allowedCategories` | subset of `esim`, `airtime`, `gift_card`, `paid_api` |
| `requireVerifiedSeller`, `allowQuoteIncrease` | booleans |
| `issuedAt`, `expiresAt` | ISO 8601 |
| `revoked` | revocation flag, re-checked before settlement |

Validation: integers, `maxPerPurchase <= totalBudget`, `expiresAt > issuedAt`. Identity of the
mandate in passports is `mandateHash = hashCanonical(mandate)`.

## PolicyDecision
`{ allowed, escalate, code: PolicyCode, reason, policyVersion }`.

`PolicyCode`: `ALLOWED`, `MANDATE_INVALID`, `MANDATE_EXPIRED`, `MANDATE_REVOKED`,
`CATEGORY_NOT_ALLOWED`, `OVER_PER_PURCHASE_LIMIT`, `OVER_TOTAL_BUDGET`, `SELLER_NOT_VERIFIED`,
`QUOTE_INCREASED`, `QUOTE_EXPIRED`, `ASSET_MISMATCH`, `HUMAN_APPROVAL_REQUIRED`,
`DUPLICATE_REQUEST`. Codes are stable API; reasons are human text.

## AgentCard
A2A / ERC-8004 subset, plus `x-trusted-checkout: { role, categories?, payTo? }` on seller cards.

## SellerAgent (interface)
`agentId`, `name`, `card`, `badge?`, `quote(req, now)`, `confirm(quote, now)`. `confirm` is the
pre-settlement re-quote that detects drift.

## SellerVerification
`{ sellerAgentId, verified, mode, source, badge?, registry?, cardHash?, issues[] }`. Produced only
by a `SellerVerifier` (hosted check-badge = REAL; local fixture = SIMULATED).

## PurchaseRequest
`{ purchaseId, idempotencyKey, category, want }`. `want` is free text and never goes on chain.

## Quote
`{ quoteId, sellerAgentId, productId, category, description, price: Money, payTo, expiresAt }`.

## ProviderEvaluation / RouteResult
Evaluation per seller: verification, `originalQuote`, `finalQuote` (after confirm), decision,
`rejected`, `rejectionReason`. `RouteResult = { considered[], selected | null, selectionReason }`.

## PurchaseState
```
requested -> approved -> payment_pending -> paid -> delivered -> completed
requested|approved -> blocked
payment_pending -> payment_failed
paid -> delivery_failed -> refund_pending -> refunded
```
Any other transition is rejected. Each transition is an audit event.

## SettlementResult
`{ ok, mode, purchaseId, amount, payTo, txHash, explorerUrl, verifiedOnChain, error? }`.
`txHash` is `null` when SIMULATED. `verifiedOnChain` is `true` only after read-back.

## AuditEvent
`{ eventId, purchaseId, type, timestamp, payload, prevHash, hash }`. Append-only via `AuditSink`.
Payloads hold codes, amounts, hashes and agent ids; never identity attributes.

## AnchorResult
`{ mode, chainHead, txHash, explorerUrl, verifiedOnChain, network }`. Real anchor = RegisterData
`TC1:<chainHead>`.

## AccountabilityPassport
Per-purchase summary: ids, `principalVerification`, `mandateHash`, `policyVersion`,
`providersConsidered[]`, `selectedProvider`, quotes, `payment`, `deliveryEvidenceHash`,
`finalState`, `eventChainHead`, `eventCount`, `anchor`, `generatedAt`. Schema:
[contracts/accountability-passport.schema.json](./contracts/accountability-passport.schema.json).

## ReputationOutcome / ReputationScore
Outcome kinds: `delivered`, `blocked`, `refund`, `dispute`, `quote_drift`, `delivery_failed`
(+ optional `amount`). Score: integer 0-100 with counters, `paidVolume` and an `explanation`.

## Clock
`() => Date`, injected everywhere time matters.
