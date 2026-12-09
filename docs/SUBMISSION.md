# Encode submission text (copy into the project page)

**Project name:** Trusted Checkout

**Tagline:** AI shopping agents buy digital goods only after proving a verified, eligible human stands behind them.

**Description**

Agents can now pay for things on their own, but a merchant selling age-restricted or sanctions-sensitive goods (gift cards, mobile top-ups, eSIMs) still can't tell who is behind an agent. Trusted Checkout is a store and a shopping agent that solve this on Concordium.

Before the store shows an agent any price, it checks two things. First, the agent must carry a *Verified by Concordium* badge that resolves to an active agent in the Concordium Agent Registry (CIS-8004), whose Agent Card hash matches the one pinned on chain. Second, the agent's owner must have proven once, with a Concordium ID zero-knowledge proof, that they are 18 or older and not a national of a sanctioned country. The store keeps only a hash of the proof and an expiry, never the attributes.

Then the agent pays over x402 on Concordium testnet. The store answers HTTP 402, the agent signs a transfer, and the store's facilitator sponsors the transaction fee, so the agent never holds gas. Every attempt, allowed or refused, is written to a per-agent spend log with the on-chain transaction hash, and daily spend caps are enforced. That gives the owner and the merchant an audit trail in the spirit of EU AI Act Article 12.

The shopping agent is built with Mastra and uses the Agent Registry MCP server as tools.

**Concordium components used**

- Concordium ID zero-knowledge proofs (age ≥ 18, nationality not in a sanctions set), verified server-side against testnet
- Agent Registry (CIS-8004 on testnet, contract 12802.0) and the Verified by Concordium badge, checked through the hosted Agent Registry API
- Agent Registry MCP server, used by the agent and by our registration script
- x402 on Concordium (`@x402/concordium`), with sponsored transactions so users never pay gas
- Concordium Node SDK (`@concordium/web-sdk`) and the Concordium Wallet for Web

**Links**

- Repo: https://github.com/lpsmurf/trusted-checkout
- Live store (testnet): https://trusted-checkout-store.vercel.app (badge `JyP9Twictrjsu9cE8DdaH`: open https://trusted-checkout-store.vercel.app/?badge=JyP9Twictrjsu9cE8DdaH for the eligibility page and spend log)
- Demo video: _fill after upload_
- CCDExplorer, agent registration: [04076fc3a85b…](https://ccdexplorer.io/testnet/transaction/04076fc3a85bc0b1033e1fd716a208d7835caac7fd0f138f0af7c277e0ff215a) (register) and [6dabed282102…](https://ccdexplorer.io/testnet/transaction/6dabed2821026f4bd603be49bb007c290d2b6bd9ee49bc1110833f02a0d9ff94) (Agent Card hash pinned on-chain)
- CCDExplorer, payment: [d396c8b4ec78…](https://ccdexplorer.io/testnet/transaction/d396c8b4ec78d0d6ffd46bf55b566102191141e39f60a2b848d71a1cb5c5ee75) (8 CCD for `esim-eu-5gb`, sponsored: the agent paid 0 fee, the store's sponsor account paid it)

**Path to production**

1. Mainnet Agent Registry (CIS-8004 10082.0) and a production agent registered and hosted by HFSP Labs.
2. Price in a regulated mainnet PLT stablecoin; run a production x402 facilitator that sponsors fees, with a managed signer for the sponsor key.
3. Replace the mock catalogue with the live HFSP Labs store and real gift card, top-up and eSIM fulfilment partners.
4. A maintained sanctions list, residence checks next to nationality, legal review per market, and a retention policy for the spend log.
5. Hosted database with backups, rate limiting, and alerts on refusals and failed settlements.

**Team:** HFSP Labs (solo).
