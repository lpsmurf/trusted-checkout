# Mandated payouts (Verified Payroll)

The same trust layer as checkout, in the other direction. Checkout bounds what an agent may **buy**; mandated payouts bound what an employer agent may **pay out**. Same building blocks: a mandate, a policy with stable codes, a hash-chained audit log, a passport, an anchor, and honest REAL/SIMULATED labels.

```
npm run demo:payroll
```

## Flow

1. **Employer agent.** The paying agent is the one registered in the Concordium Agent Registry (badge `JyP9Twictrjsu9cE8DdaH`); with `REGISTRY_MODE=real` the badge is checked live, otherwise the check is labelled SIMULATED.
2. **Payout mandate** (`data/payout-mandate.json`): per-recipient cap, batch cap, human approval above a batch total, the statement every recipient must have proven (default: 18+ and nationality not in the sanctions set, the same Concordium ID statement the store uses), optional employment-credential requirement, expiry, revocation.
3. **Recipients** are employer-local pseudonyms (`employeeRef`) with a Concordium payout account and a proof. `RecipientVerifier` has two implementations: `PresentationRecipientVerifier` (REAL: verifies a Concordium ID presentation with the same verifier as the store) and `SimulatedRecipientVerifier` (fixtures, labelled SIMULATED). The demo uses fixtures because the demo recipients have no wallets of their own.
4. **Per-recipient policy** (`tc-payout-policy/1.0.0`): `RECIPIENT_NOT_VERIFIED`, `GRANT_EXPIRED`, `STATEMENT_MISMATCH`, `EMPLOYMENT_CREDENTIAL_REQUIRED`, `INVALID_PAYOUT_ACCOUNT`, `OVER_RECIPIENT_CAP`, `OVER_BATCH_CAP`, `DUPLICATE_RECIPIENT`, plus mandate-level codes. A bad recipient is **blocked and held**, the rest of the batch still pays. The batch cap is applied in `employeeRef` order, so the plan is deterministic; the plan hash does not depend on input order.
5. **Execution.** `ConcordiumTransferAdapter` (REAL with `PAYOUT_MODE=real`): one CCD transfer per allowed recipient from the employer's account, waited for and read back from the chain. Each recipient is paid at most once per batch; a transfer that throws is recorded as UNCERTAIN and never retried automatically.
6. **Proof.** Every decision and transfer is an audit event (pseudonyms and hashes only). The batch ends in a **Payout Passport** (`data/runs/payroll/payout-passport.json`); with `ANCHOR_MODE=real` the chain head is anchored with `RegisterData` and read back.

Demo batch: emp-001 and emp-002 are paid; emp-003 (grant expired), emp-004 (proof does not verify), emp-005 (over the per-recipient cap) and emp-006 (invalid account) are blocked with reasons.

## What this does not claim

- Base Concordium identity proves account control and selected attributes, **not employment**. If employment matters, set `requireEmploymentCredential` and supply an issuer-backed credential reference; verifying that credential is the issuer's job and is roadmap here.
- Payouts are push transfers, not x402: there is no priced resource and no paywall.
- Account addresses and transfers are public on chain; pseudonyms are not anonymity.
- Payouts are in CCD on testnet; sponsored PLT payouts are the production path (see `docs/mainnet-plan.md`).

`createPayrollPayoutPlan` (pure, fail-fast preview planner from the first version of this branch) is kept for compatibility; the public `/payroll/preview` store route was removed so the live store only exposes checkout.

## Real run

```
REGISTRY_MODE=real PAYOUT_MODE=real PAYOUT_WALLET=./owner.export ANCHOR_MODE=real ANCHOR_WALLET=./owner.export npm run demo:payroll
```
Pays 2 + 3 CCD from the owner account to the project's own testnet accounts (agent and store).
