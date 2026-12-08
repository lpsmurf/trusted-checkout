# Path to production (draft)

What it takes to go from this testnet build to mainnet and real users:

1. **Registry**: point the badge gate at the mainnet CIS-8004 Agent Registry `<10082,0>` (CIS-8 `<10081,0>`); register the production agent and host its card on HFSP infrastructure.
2. **Payments**: price in a regulated mainnet PLT stablecoin; run or contract a production x402 facilitator that sponsors fees; monitor settlement (HFSP Colosseum dashboard).
3. **Store**: replace the mock catalogue with an adapter to the live HFSP store (store.hfsp.cloud) and real fulfilment partners for gift cards, top-ups and eSIMs.
4. **Compliance**: replace the demo sanctions set with a maintained list; add residence checks alongside nationality; legal review of age and sanctions requirements per market; retention policy for the spend log (Art. 12).
5. **Operations**: hosted database with backups, rate limiting, alerting on refusals and failed settlements, key management (HSM / managed signer) for the sponsor account.
