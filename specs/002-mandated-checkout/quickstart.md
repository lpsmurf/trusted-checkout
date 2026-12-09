# Quickstart: Mandated Checkout (v2)

Node 22, pnpm 9. All commands from the repo root. Offline mode needs no keys and no network.

## Offline (default: everything SIMULATED except what you opt into)

```bash
pnpm install
pnpm test                    # all packages, v1 tests included

npm run demo                 # all four scenarios, writes run.json per scenario
npm run demo:happy           # Atlas selected; CheapSIM SELLER_NOT_VERIFIED; DriftMobile QUOTE_INCREASED
npm run demo:unverified      # CheapSIM (cheapest) refused SELLER_NOT_VERIFIED; never paid
npm run demo:quote-drift     # DriftMobile 7 -> 11 CCD at confirmation -> rerouted
npm run demo:over-budget     # remaining budget too low -> OVER_TOTAL_BUDGET, no payment

npm run audit:verify         # recompute the hash chain of the last run; must match passport head
npm run audit:tamper-test    # alter one event in a copy; verification must fail at that index
npm run audit:anchor         # anchor the chain head (simulated unless ANCHOR_MODE=real)

npm run dashboard            # serve apps/dashboard, reads run.json; every row labelled REAL/SIMULATED

npm run card:verify          # check the buyer agent card hash against the hosted check-badge
npm run register:dry-run     # build the registration payload without signing or submitting
npm run submission:verify    # check README links, tx hashes read back, required artifacts present
```

## Real testnet mode (key-holding machine only)

Keys never leave that machine and are never committed. Set:

| Variable | Meaning |
|---|---|
| `SETTLEMENT_MODE=real` | Atlas payment goes over x402 to the live store |
| `ANCHOR_MODE=real` | chain head anchored with RegisterData `TC1:<head>` |
| `STORE_URL` | `https://trusted-checkout-store.vercel.app` |
| `AGENT_BADGE` | buyer agent badge, `JyP9Twictrjsu9cE8DdaH` |
| `AGENT_WALLET` | path to the buyer agent's testnet wallet export (pays via sponsored x402) |
| `ANCHOR_WALLET` | path to the operator wallet export that signs the RegisterData tx |

```bash
SETTLEMENT_MODE=real ANCHOR_MODE=real \
STORE_URL=https://trusted-checkout-store.vercel.app \
AGENT_BADGE=JyP9Twictrjsu9cE8DdaH \
AGENT_WALLET=/path/to/agent.export ANCHOR_WALLET=/path/to/anchor.export \
npm run demo:happy

npm run audit:verify && npm run submission:verify
```

Expected: `settlement.mode = REAL`, `verifiedOnChain = true`, and an `anchor.txHash` whose
CCDExplorer page shows the `TC1:` payload. CheapSIM and DriftMobile remain SIMULATED until they are
registered on the testnet registry (P1). The buyer agent still needs a valid v1 eligibility grant
on the store (see `docs/RUNBOOK.md`).
