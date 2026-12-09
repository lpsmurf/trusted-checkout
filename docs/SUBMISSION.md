# Encode submission text (copy into the project page)

**Project name:** Trusted Checkout

**Tagline:** The trust and authorization layer for autonomous commerce. Verified. Blocked. Rerouted. Paid. Proven.

**Description**

An Agent Registry proves that an agent exists, but existence is not authority. Trusted Checkout lets people give AI agents bounded purchasing power and gives merchants proof of who is behind an agent.

**How it differs from "a shopping agent with a mandate and an ID proof":** that is our first step, not the product. Trusted Checkout adds a trust router that verifies and reroutes sellers, a hash-chained audit log, an Accountability Passport per purchase, an on-chain anchor and an EU AI Act Article 12 record, all on a live x402 store. The ID grant is narrow: one badge, bound to that badge's current on-chain owner and to the exact eligibility policy (by SHA-256 digest), proved against a single-use challenge, valid 24 hours; only the proof hash, the statement and the expiry are stored.

A verified principal (Concordium ID zero-knowledge proof: 18+, nationality not in a sanctions set, nothing stored but a hash) issues a spending mandate: per-purchase cap, total budget, allowed categories, verified sellers only, no quote increases, human approval above a threshold, expiry and revocation. The buyer agent is registered in the Concordium Agent Registry (CIS-8004) with a Verified by Concordium badge.

The agent's trust router asks every seller for a quote, verifies each seller through a registry verifier, runs every quote through a policy firewall with stable reason codes, re-confirms the quote just before paying, and refuses or reroutes. In the demo, CheapSIM (cheapest, unverified) is blocked, DriftMobile (verified, but raises 7 to 11 CCD at confirmation) is rejected and rerouted, and Atlas eSIM is selected. Atlas is our live store: it answers HTTP 402 and is paid over x402 on Concordium testnet with the fee sponsored, so the agent never holds gas.

Every policy decision and state transition is a hash-chained audit event. Each purchase produces an Accountability Passport (JSON, no PII) and the chain head is anchored on testnet with a RegisterData transaction that is read back before it is reported. Seller reputation is a deterministic function of audited outcomes only. A judge dashboard shows the whole flow and labels every integration REAL or SIMULATED.

**Where it sits in Concordium's agent stack**

Concordium positions itself as accountability infrastructure for the agent economy and answers three questions on chain: *who is this agent* (Agent Registry, CIS-8004), *who owns it* (Verified by Concordium Keys, CIS-8) and *what business is behind it* (Verified by Concordium Domain Control). Trusted Checkout adds the questions a merchant asks next: *what may this agent buy, and how much* (the mandate and policy firewall), *is the seller trustworthy and did it keep its quote* (the trust router), and *can we prove what happened* (the audit chain, Accountability Passport and on-chain anchor). Our agent uses the "one agent, one account, native" topology with self-custody of its key; payments are sponsored, so the agent never holds gas. Every x402 payment is tied to a registered agent whose owner proved 18+ and a non-sanctioned nationality.

**How it answers the brief**

- *Make an agent accountable:* our Mastra shopping agent is registered in the Agent Registry with an ERC-8004 Agent Card and a Verified by Concordium badge, buys only under a bounded mandate, pays over x402, and leaves a hash-chained, anchored record of every decision.
- *Verified human behind it:* the store sells only to a badge whose on-chain owner proved 18+ and a non-sanctioned nationality with Concordium ID (Verify and Access pattern). No personal data is stored, only a proof hash and an expiry.
- *Pay and get paid on its own:* the agent pays the store over x402 with sponsored fees. With mandated payouts, the same registered agent pays verified recipients under a payout mandate (`npm run demo:payroll`).
- *Check other agents before dealing with them:* the agent checks badges through the Agent Registry MCP server (`check_badge`, `verify_agent_card` tools in Mastra) and the store checks them through the hosted check-badge API before showing a price.
- *Leave a record (EU AI Act Article 12):* automatic, tamper-evident event logs, an Accountability Passport per purchase, the chain head anchored on testnet, and a lawful route from agent to accountable owner through the badge, the owner account and Concordium's Identity Disclosure Process (Identity Provider plus Privacy Guardians, on court order). See `docs/eu-ai-act-article-12.md`.

**Concordium components used**

- Concordium ID (Verify and Access): zero-knowledge proofs of age and nationality from the owner's Concordium Wallet, verified server-side against testnet; only proof hashes stored
- Agent Registry: our agent is minted as a CIS-8004 agent (a CIS-2 token, testnet contract 12802.0) whose Agent Card (ERC-8004 format) is protected by its on-chain SHA-256 hash, with the Verified by Concordium badge; registered from our own script
- Agent Registry MCP server (used by the agent and by the registration script) and the hosted check-badge API
- x402 on Concordium (`@x402/concordium`) with sponsored transactions: the agent pays no fees
- RegisterData transactions to anchor the audit-chain head; plain CCD transfers for mandated payouts
- Concordium Node SDK (`@concordium/web-sdk`), Concordium Wallet for Web
- Payments are in CCD on testnet; the same x402 code accepts Protocol-Level Tokens, which is the production plan

**Judging criteria**

1. *Depth of integration:* identity (ZK proof gate bound to the badge owner), registry (registration, card hash pinning, badge checks over MCP and REST), payments (x402 with sponsored transactions), plus on-chain anchoring. Each is used in the main flow, not as a side demo.
2. *Path to production:* below, with dated milestones, key custody, sponsorship abuse controls and fee economics measured on testnet in `docs/mainnet-plan.md`.
3. *It works:* the live store, the real testnet transactions below, a dashboard of the real run, `npm run demo` end to end, and 493 passing tests. Every integration is labelled REAL or SIMULATED.
4. *Usefulness:* merchants selling age-restricted or sanctions-sensitive digital goods (eSIMs, top-ups, gift cards) cannot serve agents today without knowing who is behind them; owners cannot hand agents money without limits; employers need auditable agent payouts.

**What is real and what is simulated:** see the table in the README. With `REGISTRY_MODE=real` every seller is checked against the live testnet Agent Registry: Atlas eSIM and DriftMobile are registered (owned by the store account) and CheapSIM, unregistered on purpose, is refused live. The buyer registration, the store's identity gate, the x402 payment and the anchor are real on testnet too. Offline runs use a local registry fixture and say so (SIMULATED).

**Links**

- Repo: https://github.com/lpsmurf/trusted-checkout
- Site: https://trusted-checkout-site.vercel.app (tutorial https://trusted-checkout-site.vercel.app/tutorial, pitch deck https://trusted-checkout-site.vercel.app/deck with PDF https://trusted-checkout-site.vercel.app/trusted-checkout-deck.pdf, FAQ https://trusted-checkout-site.vercel.app/faq)
- Live store (testnet): https://trusted-checkout-store.vercel.app (badge `JyP9Twictrjsu9cE8DdaH`: open https://trusted-checkout-store.vercel.app/?badge=JyP9Twictrjsu9cE8DdaH for the eligibility page and spend log)
- Demo video: _fill after upload_
- Agent Registry (testnet), our agent: **Agent #2051**, badge `JyP9Twictrjsu9cE8DdaH`, active, native, Verified by Concordium, listed at https://testnet-agent-registry.concordium.com/dashboard; checked with the Agent Registry MCP server, see `docs/registry-verification.md` (switch the network to Testnet). Hosted badge check, every check passing (card fetched, on-chain hash matches, owner and contracts match): https://agent-registry-mcp.concordium.com/v1/badge-check/JyP9Twictrjsu9cE8DdaH
- CCDExplorer, agent registration: [04076fc3a85b…](https://ccdexplorer.io/testnet/transaction/04076fc3a85bc0b1033e1fd716a208d7835caac7fd0f138f0af7c277e0ff215a) (register) and [6dabed282102…](https://ccdexplorer.io/testnet/transaction/6dabed2821026f4bd603be49bb007c290d2b6bd9ee49bc1110833f02a0d9ff94) (Agent Card URI and SHA-256 hash updated on chain, `URIUpdated`)
- CCDExplorer, payment (v1): [d396c8b4ec78…](https://ccdexplorer.io/testnet/transaction/d396c8b4ec78d0d6ffd46bf55b566102191141e39f60a2b848d71a1cb5c5ee75) (8 CCD for `esim-eu-5gb`, sponsored: the agent paid 0 fee, the store's sponsor account paid it)
- CCDExplorer, v2 payment to Atlas: [c453a7c4f87e…](https://ccdexplorer.io/testnet/transaction/c453a7c4f87e7019d720844fe1c6d167662014ceb819045fe13c1399846d6c54) (8 CCD x402 payment to the store account from the mandated checkout run, verified on chain)
- CCDExplorer, v2 audit anchor: [bf7d1e10cc7a…](https://ccdexplorer.io/testnet/transaction/bf7d1e10cc7ae3751258603a1b37d01033986576a08e4c324ad79dfd0e047ace) (RegisterData of that run's audit-chain head, read back and matched)
- CCDExplorer, v3 run (every seller checked against the live Agent Registry, every integration REAL): payment to Atlas [a3a72aa6dc06…](https://ccdexplorer.io/testnet/transaction/a3a72aa6dc06c751988af6bcaf74cce8b6361cd22eab31c7201fa90a733a7a57), audit anchor [2e79abe60571…](https://ccdexplorer.io/testnet/transaction/2e79abe60571fd1c8884de0c93aef2320341156e02fe10d9c7327bd812f3479a) (read back and matched); happy path: payment [f98ab537d399…](https://ccdexplorer.io/testnet/transaction/f98ab537d3992a88e6f99d2c0837f8cc52ae5dacda7942bb661d646f81ff0942), anchor [1927c1604bb4…](https://ccdexplorer.io/testnet/transaction/1927c1604bb450b0ccb4cdee8044199064e20c6f3e94242d7635aab8dd2e0545)
- Refusals anchored on testnet (each RegisterData anchor read back and matched to its run's chain head):
  - Unverified seller (CheapSIM only): refused by the live registry check (no badge, `SELLER_NOT_VERIFIED`), no payment. Anchor [2b5386dd5c56…](https://ccdexplorer.io/testnet/transaction/2b5386dd5c5671b707dda54451f0d85d1ddf42595a4ad9b2b7725cfa7dd86205)
  - Quote drift: DriftMobile 7 to 11 CCD rejected (`QUOTE_INCREASED`), rerouted to Atlas eSIM and paid 8 CCD over x402. Payment [a4fd5fbe72de…](https://ccdexplorer.io/testnet/transaction/a4fd5fbe72deb9e97cdd35fe602cd9f365005b2ce2bbe3d9ba83a557f2ae6d33), anchor [bcf4edd8f5d9…](https://ccdexplorer.io/testnet/transaction/bcf4edd8f5d99d7c7dc89aea7fe4af99f646521d7896a780f7afd9fbaaac3e64)
  - Over budget: Atlas and DriftMobile verified live, then blocked by the mandate (`OVER_TOTAL_BUDGET`); CheapSIM refused (no badge); no payment. Anchor [12a7d440b026…](https://ccdexplorer.io/testnet/transaction/12a7d440b0261a90f961c289d70eac997bda082a6e2a600769f456ef5b355f36)
- Seller agents on the testnet Agent Registry (hosted badge check passes for both): Atlas eSIM, badge `JyP9WE9tbz6BJFMdnp7z7` (register [1ee9c864b011…](https://ccdexplorer.io/testnet/transaction/1ee9c864b011ad1d3e57997a1ffab1fa19c1c13a191e0d0cc01845ce3f63a585), card pinned [c88fb7fa0fe0…](https://ccdexplorer.io/testnet/transaction/c88fb7fa0fe0334356be8ea33279e9739cd40ea17764f7391cbaae04e57c8250)), https://agent-registry-mcp.concordium.com/v1/badge-check/JyP9WE9tbz6BJFMdnp7z7; DriftMobile, badge `JyP9WFFNY1b78NbRdPDRh` (register [0297ecc38d39…](https://ccdexplorer.io/testnet/transaction/0297ecc38d392f804bfeecb88603cec6e3450de9aa4ca97b67d0b9a59ff628fb), card pinned [64f0ad4aa18a…](https://ccdexplorer.io/testnet/transaction/64f0ad4aa18a5f731d367ae5a0b4d4be55481e7dc2298c83a14a343cece96ad9)), https://agent-registry-mcp.concordium.com/v1/badge-check/JyP9WFFNY1b78NbRdPDRh

**Path to production** (full plan: `docs/mainnet-plan.md`)

1. Q1 2027: mainnet Agent Registry (CIS-8004 10082.0); register the production agent and the first real seller agents so seller checks are live; replace the mock catalogue with the HFSP Labs store and real eSIM, top-up and gift card fulfilment partners; sponsor keys in a KMS.
2. Price in a regulated mainnet PLT stablecoin; run a production x402 facilitator with sponsorship caps per agent and per day. Fees are energy-based and euro-pegged (cents on mainnet); sponsorship is priced into orders, capped per agent, and anchors are batched.
3. Compliance: a maintained sanctions list, residence checks next to nationality, legal review per market, a DPIA, and a retention policy for audit logs and passports.
4. Q2 2027: merchant SDK (seller card, quote and confirm endpoints, registry onboarding), 5 merchants live, one agent platform integrated, monitoring and alerts on refusals and failed settlements.
5. Q3 2027: conditional settlement on Protocol-Level Locks instead of an own escrow contract, delegated mandates, mandated payouts with sponsored PLT transfers.
6. Owner and business checks on sellers: Verified by Concordium Keys (CIS-8) to bind agent signing keys, including agents that run on Ethereum or Solana, and Verified by Concordium Domain Control so a seller agent proves the business behind its domain. The trust router's seller verifier already takes these as inputs.
7. Business model: a small fee per checked transaction for merchants, and a subscription for agent platforms that need mandates and passports.

**Team:** HFSP Labs (solo).
