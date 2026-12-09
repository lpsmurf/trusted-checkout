# Record keeping in the spirit of EU AI Act Article 12

Article 12 asks high-risk AI systems to log events automatically over their lifetime, so that what the system did can be traced and checked. A shopping or payout agent is not necessarily high-risk, but any business that lets an agent spend money needs the same thing: a record of what the agent was allowed to do, what it did, and who answers for it. This is how Trusted Checkout provides that record. It is engineering support for record keeping, not a legal compliance claim.

## What is logged, automatically

Every purchase or payout batch writes events to a hash-chained audit log (`packages/audit-passport`), with no manual step:

| Event | What it records |
|---|---|
| `mandate.loaded` / `payout.mandate_loaded` | which mandate applied (its hash), limits, categories, expiry |
| `buyer.verified` | the agent's registry check: badge, mode, source |
| `router.discovered`, `seller.verified` / `seller.unverified` | every provider considered and how it was verified |
| `policy.allowed` / `policy.refused` / `policy.escalated` | each policy decision with a stable code, a human reason and the policy version |
| `router.rejected`, `router.rerouted`, `router.selected` | why providers were refused and why the chosen one won |
| `state.*` | every step of the purchase: approved, payment pending, paid, delivered, completed, or blocked / failed / refund |
| `settlement.challenge`, `payout.paid` | what was paid, to whom, the transaction hash, whether it was read back from chain |

Each event has a timestamp, an ID, the previous event's hash and its own hash over canonical JSON. Editing or deleting any earlier event breaks verification (`npm run audit:tamper-test`).

## Integrity anyone can check

- The purchase ends in an **Accountability Passport**: who authorised it (mandate hash, principal statement), which rules applied, who was refused and why, what was paid and delivered, and the head of the event chain.
- The chain head is **anchored on Concordium testnet** with a `RegisterData` transaction (`TC1:<head>`), read back before it is reported. Example: [bf7d1e10…](https://ccdexplorer.io/testnet/transaction/bf7d1e10cc7ae3751258603a1b37d01033986576a08e4c324ad79dfd0e047ace). Anyone holding the events can recompute the head and compare it with the chain.

## A lawful route from agent to accountable owner

1. The agent carries a **Verified by Concordium badge**, which resolves to a CIS-8004 entry in the Agent Registry. That entry names the **owner account** on chain.
2. The store only sells to a badge whose **on-chain owner** has proven, with a **Concordium ID** zero-knowledge proof, that they are 18+ and not a national of a sanctioned country. The paying wallet is bound to that grant.
3. On Concordium every account is opened from a Concordium ID (Base ID) issued by an approved Identity Provider. The link between an account and its owner's Identity Credential is encrypted on chain (the Public Holder Identifier) and can only be opened through Concordium's **Identity Disclosure Process**: an Authority with court orders (in the Privacy Guardians' and the Identity Provider's jurisdictions) asks the Privacy Guardians and the Identity Provider to disclose who holds a given account.

So a regulator or court can go from an audit record to the badge, to the owner account, to a real person, through Concordium's Identity Disclosure Process. Neither the merchant nor Trusted Checkout ever holds that person's identity data.

## Data minimisation

Logs never contain names, dates of birth, nationality, document data, prompts, or delivery codes. The audit log rejects payloads with such keys (`DENYLISTED_KEYS`). Only hashes go on chain. Recipients in payouts are employer-local pseudonyms.

## Retention

Retention periods, export to the merchant's records system and deletion rules are in [`mainnet-plan.md`](mainnet-plan.md) (privacy and data retention).
