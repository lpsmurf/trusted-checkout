# Encode submission text (copy into the project page)

**Project name:** Trusted Checkout

**Tagline:** The trust and authorization layer for autonomous commerce. Verified. Blocked. Rerouted. Paid. Proven.

**Description**

An Agent Registry proves that an agent exists, but existence is not authority. Trusted Checkout lets people give AI agents bounded purchasing power and gives merchants proof of who is behind an agent.

A verified principal (Concordium ID zero-knowledge proof: 18+, nationality not in a sanctions set, nothing stored but a hash) issues a spending mandate: per-purchase cap, total budget, allowed categories, verified sellers only, no quote increases, human approval above a threshold, expiry and revocation. The buyer agent is registered in the Concordium Agent Registry (CIS-8004) with a Verified by Concordium badge.

The agent's trust router asks every seller for a quote, verifies each seller through a registry verifier, runs every quote through a policy firewall with stable reason codes, re-confirms the quote just before paying, and refuses or reroutes. In the demo, CheapSIM (cheapest, unverified) is blocked, DriftMobile (verified, but raises 7 to 11 CCD at confirmation) is rejected and rerouted, and Atlas eSIM is selected. Atlas is our live store: it answers HTTP 402 and is paid over x402 on Concordium testnet with the fee sponsored, so the agent never holds gas.

Every policy decision and state transition is a hash-chained audit event. Each purchase produces an Accountability Passport (JSON, no PII) and the chain head is anchored on testnet with a RegisterData transaction that is read back before it is reported. Seller reputation is a deterministic function of audited outcomes only. A judge dashboard shows the whole flow and labels every integration REAL or SIMULATED.

**Concordium components used**

- Concordium ID zero-knowledge proofs (Verify and Access pattern), verified against testnet; only proof hashes stored
- Agent Registry (CIS-8004 on testnet, contract 12802.0), Verified by Concordium badge, hosted check-badge API and MCP server
- x402 on Concordium (`@x402/concordium`) with sponsored transactions
- RegisterData transactions to anchor the audit-chain head
- Concordium Node SDK (`@concordium/web-sdk`), Concordium Wallet for Web

**What is real and what is simulated:** see the table in the README. The seller agents, Atlas included, are verified against a local registry fixture (SIMULATED) because they have no testnet badge yet; the buyer registration, the store's identity gate, the x402 payment and the anchor are real on testnet.

**Links**

- Repo: https://github.com/lpsmurf/trusted-checkout
- Live store (testnet): https://trusted-checkout-store.vercel.app (badge `JyP9Twictrjsu9cE8DdaH`: open https://trusted-checkout-store.vercel.app/?badge=JyP9Twictrjsu9cE8DdaH for the eligibility page and spend log)
- Demo video: _fill after upload_
- CCDExplorer, agent registration: [04076fc3a85b…](https://ccdexplorer.io/testnet/transaction/04076fc3a85bc0b1033e1fd716a208d7835caac7fd0f138f0af7c277e0ff215a) (register) and [6dabed282102…](https://ccdexplorer.io/testnet/transaction/6dabed2821026f4bd603be49bb007c290d2b6bd9ee49bc1110833f02a0d9ff94) (Agent Card hash pinned on-chain)
- CCDExplorer, payment (v1): [d396c8b4ec78…](https://ccdexplorer.io/testnet/transaction/d396c8b4ec78d0d6ffd46bf55b566102191141e39f60a2b848d71a1cb5c5ee75) (8 CCD for `esim-eu-5gb`, sponsored: the agent paid 0 fee, the store's sponsor account paid it)
- CCDExplorer, v2 payment to Atlas: [c453a7c4f87e…](https://ccdexplorer.io/testnet/transaction/c453a7c4f87e7019d720844fe1c6d167662014ceb819045fe13c1399846d6c54) (8 CCD x402 payment to the store account from the mandated checkout run, verified on chain)
- CCDExplorer, v2 audit anchor: [bf7d1e10cc7a…](https://ccdexplorer.io/testnet/transaction/bf7d1e10cc7ae3751258603a1b37d01033986576a08e4c324ad79dfd0e047ace) (RegisterData of that run's audit-chain head, read back and matched)

**Path to production**

1. Mainnet Agent Registry (CIS-8004 10082.0) and a production agent registered and hosted by HFSP Labs.
2. Price in a regulated mainnet PLT stablecoin; run a production x402 facilitator that sponsors fees, with a managed signer for the sponsor key.
3. Replace the mock catalogue with the live HFSP Labs store and real gift card, top-up and eSIM fulfilment partners.
4. A maintained sanctions list, residence checks next to nationality, legal review per market, and a retention policy for the spend log.
5. Hosted database with backups, rate limiting, and alerts on refusals and failed settlements.

**Team:** HFSP Labs (solo).
