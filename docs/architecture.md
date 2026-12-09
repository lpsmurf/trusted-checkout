# Architecture (v2: Mandated Checkout)

Spec and plan: `specs/002-mandated-checkout/`. v1 store internals (badge gate, eligibility gate,
spend cap, x402 paywall) are in `specs/001-trusted-checkout/plan.md` and unchanged.

## Components

```
 Principal (verified, Concordium ID ZK proof: 18+, not sanctioned; only proof hash kept)
     | issues bounded, expiring, revocable mandate
     v
 +----------------------------- Buyer side (apps/demo, apps/agent) -----------------------------+
 |  mandates --> policy-engine <-- trust-router --quote/confirm--> Seller agents                |
 |                   |                 |                            - Atlas eSIM  (live store)   |
 |                   |                 +--verify--> registry         - CheapSIM    (fixture)      |
 |                   |                              seller verifier  - DriftMobile (fixture)      |
 |                   v                              (hosted check-badge | local fixture)         |
 |              audit-passport  <-- every decision and state transition                         |
 |                   ^                                                                           |
 |  fulfillment (state machine) --> settlement (bound challenge, idempotency)                   |
 |                                     | X402StoreSettlement           | SimulatedSettlement     |
 |  reputation (pure fn of audited outcomes)                                                     |
 +-------------------------------------|---------------------------------------------------------+
                                       | x402 (HTTP 402, sponsored PLT/CCD transfer)
                                       v
            Store API = Atlas (trusted-checkout-store.vercel.app): badge gate -> grant -> 402 -> settle
                                       |
                                       v
 Concordium testnet:  Agent Registry CIS-8004 <12802,0>   x402 transfer tx   RegisterData "TC1:<head>"
                                       ^
 apps/dashboard (static) <-- run.json + passport (REAL/SIMULATED label per integration)
```

## Request flow

1. Load mandate; validate (integers, limits, expiry); compute `mandateHash`.
2. `trust-router` asks every seller for a quote and the seller verifier for a `SellerVerification`.
3. `policy-engine` evaluates each (mandate status, category, limits, budget, verified seller,
   asset, approval threshold, duplicate). Each decision is an audit event.
4. Router orders eligible sellers by final price then `agentId`, calls `confirm()` on the first.
   Drift (`QUOTE_INCREASED`) or expiry (`QUOTE_EXPIRED`) rejects it and moves to the next.
5. `fulfillment`: `requested -> approved -> payment_pending`. Mandate expiry and revocation are
   re-checked.
6. `settlement` builds a challenge bound to payTo, amount, asset, purchaseId, quote expiry and the
   idempotency key; pays via x402 to the store (real) or simulates. Real hashes are read back.
7. `paid -> delivered -> completed` with a delivery evidence hash, or a failure branch.
8. `audit-passport` builds the Accountability Passport, anchors the chain head, writes `run.json`.

## Trust boundaries

| Boundary | What crosses it | What we trust / check |
|---|---|---|
| Principal -> buyer | mandate | Principal proven by Concordium ID ZK proof; mandate hashed, limits enforced locally |
| Buyer -> seller agents | purchase request, quotes | Sellers untrusted: verified via registry, quote re-confirmed, challenge bound to quote |
| Buyer -> Agent Registry | badge lookup | Hosted check-badge result taken as REAL only for badges it validates; outage = unverified |
| Buyer -> store (Atlas) | x402 payment | Store enforces its own v1 gates; buyer checks 402 requirement matches approved quote |
| Buyer -> chain | tx submit / read back | Only read-back, finalized, successful txs count (`verifiedOnChain`) |
| Run artifacts -> auditor | passport, events | Auditor recomputes the chain; head compared to on-chain anchor |

Keys: buyer agent wallet and anchor wallet live only on the machine running the real demo. The
store's sponsor key lives in Vercel env. No key is in the repo.

## What is enforced where

| Claim | Enforced | Notes |
|---|---|---|
| Buyer agent is registered and Active, card hash matches | On-chain (CIS-8004), checked by store | v1, REAL |
| Principal is 18+ and not sanctioned | Off-chain verification of on-chain-anchored ZK credential | v1, REAL in store flow; mandate stores proof hash only |
| Payment amount and recipient | On-chain (x402 transfer), off-chain binding to quote | REAL for Atlas in real mode |
| Fees sponsored | On-chain (sponsored tx) | v1, REAL |
| Mandate limits, expiry, revocation | Off-chain (policy-engine) | Not on chain; mandate hash in passport |
| Seller verification for Atlas, DriftMobile | Hosted Agent Registry check-badge (testnet badges, cards served by the store) | REAL with `REGISTRY_MODE=real` |
| Seller verification for CheapSIM | Hosted check: no badge presented, refused | REAL with `REGISTRY_MODE=real` |
| Seller verification, offline runs | Local registry fixture | SIMULATED |
| Quote drift detection, routing | Off-chain (trust-router) | Deterministic |
| Audit log integrity | Off-chain hash chain; head anchored on-chain (RegisterData) | Anchor REAL with `ANCHOR_MODE=real`, else SIMULATED |
| Delivery / refunds | Off-chain workflow states | Not escrow |
| Reputation | Off-chain pure function | Local only |
| Escrow, disputes, delegation, credit lines, global reputation, cross-chain | Not built | Roadmap |

## Modes

- `SETTLEMENT_MODE=real|simulated`, `ANCHOR_MODE=real|simulated` (default simulated).
- Store `MOCK_MODE=1` (v1) simulates registry, proof and payment for the store itself; `/healthz`
  and the buyer page report it.
- Every result object carries `mode: "REAL" | "SIMULATED"`; the dashboard renders it per row.

## Relation to the official Concordium dApp examples

We compared our identity, sponsorship and payout code with [Concordium/concordium-dapp-examples](https://github.com/Concordium/concordium-dapp-examples). The examples show the patterns; we use the same SDK calls and add the production checks their comments call for.

| Official example | Same pattern here | What we add |
|---|---|---|
| `simpleAgeVerification`: `Web3StatementBuilder().addForIdentityCredentials([0..5], …)` and `requestVerifiablePresentation`, with a hard-coded challenge and a `TODO: Verify the proof` | `packages/identity` builds the same statement (18+ via `addMinimumAge`, plus `addNonMembership` on nationality) and the buyer page requests it from the Concordium Wallet | a fresh, single-use challenge per badge (10 min); server-side `verifyPresentation` against testnet; every credential must be `Active`; the proving account must be the badge's on-chain owner; only the proof hash and expiry are stored |
| `DevnetSponsoredTx`: a backend sponsor service builds the transaction and signs it with `Transaction.sponsor(...)` so the user pays no fee | `@x402/concordium` (used by `packages/payments`) builds the same sponsored transaction during x402 settlement; the store's account is the sponsor ([payment tx](https://ccdexplorer.io/testnet/transaction/c453a7c4f87e7019d720844fe1c6d167662014ceb819045fe13c1399846d6c54) shows "Sponsored Account Transaction") | the payment is bound to recipient, amount, asset, purchase id and quote expiry, idempotent, and only sponsored for a badge that passed the identity gate and the mandate; integer amounts only (the example parses decimals with `parseFloat`) |
| `compliant-reward-distribution`: the server checks a ZK proof before an account may receive a reward | mandated payouts (`packages/payroll`): every recipient is checked against the mandate's statement before any transfer | per-recipient policy codes, batch caps, pay-once transfers read back from the chain, and a Payout Passport in the audit chain |
