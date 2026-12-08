# Quickstart: Trusted Checkout (testnet)

Prerequisites: Node 22, pnpm 9, a Concordium testnet wallet with a testnet identity, test CCD
from the faucet (for registration only), and a testnet PLT balance for the agent wallet.

```bash
pnpm install
cp .env.example .env          # fill in node URL, facilitator URL, sponsor key, PLT id, registry index
pnpm --filter store-api dev   # http://localhost:3001
pnpm register-agent           # builds + hosts card, registers CIS-8004 agent, prints badge
pnpm --filter buyer-web dev   # http://localhost:3000 -> connect wallet -> prove eligibility
pnpm demo                     # agent buys an eSIM end to end; prints tx hash + CCDExplorer link
```

Expected `pnpm demo` output: catalogue listed → 402 received → payment settled (tx hash) →
200 with `TESTNET-` code → spend log shows 1 allowed entry.
