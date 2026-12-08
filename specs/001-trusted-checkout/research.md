# Research: Trusted Checkout

Findings gathered 2026-12-08. **(guess)** marks items not confirmed in docs.

## R1. Agent Registry and badge
- Decision: register via the hosted Agent Registry MCP `build_*` tools (`build_agent_card`,
  `build_register`, `build_set_agent_uri`), signing with the owner's testnet account.
- Facts: CIS-8004 = agent registry (agent = CIS-2 NFT pointing at an Agent Card, SHA-256 pinned
  on chain); CIS-8 = external key registry (bind EVM/Solana keys). Mainnet indexes: CIS-8004
  `<10082,0>`, CIS-8 `<10081,0>`. Testnet indexes: query `contract_info` with `network: testnet`.
- Badge = the agent NFT's CIS-2 token address (Base58Check short form or CAIP-19). Verify: parse →
  trusted contract → `agent_of(token_id)` Active → fetch `agent_uri`, SHA-256 == `metadata_hash`.
  Convenience endpoint: `https://agent-registry-mcp.concordium.com/v1/badge-check/{short}`.
- Caveat from the skill file: CIS-10 bindings are broken on the live deployment; use CIS-8.
- Sources: docs.concordium.com technical-reference/agent-registry (index, concordium-badge),
  Agent Registry skill.md.

## R2. Identity proofs
- Decision: account-credential proof with two statements: date of birth in range (<= today − 18y)
  and nationality NOT in the sanctions set; verified server side with `@concordium/web-sdk`.
- Pattern: Verify & Access tutorial (Next.js + verifier + WalletConnect), testnet gallery demo
  (age and EU residency gating) at gallery.testnet.concordium.com.
- **(guess)** exact SDK function names for statement building / verification — confirm against
  concordium-dapp-examples before coding.
- Privacy note: the store learns an account/credential, not attributes. Phrase as "no personal
  attributes revealed or stored".

## R3. x402 on Concordium + sponsorship
- `@x402/concordium` (client, server, facilitator), merged into the x402 Foundation repo (PR #2390,
  June 2026). Scheme `exact`. Payments settle in PLT stablecoins; the facilitator is named as
  sponsor and pays the CCD fee (Protocol 10 sponsored transactions).
- **(guess)** public testnet facilitator URL — ask in Discord; fallback: run the facilitator from
  the package with our own sponsor key (sponsor service tutorial: `Transaction.tokenUpdate`,
  `Transaction.sponsor`, `TransactionExpiry.futureMinutes`).
- **(guess)** any PLT works on testnet; pick one listed on CCDExplorer testnet or request issuance.

## R4. Agent framework
- Decision: Mastra. Luis already shipped Clawdrop on Mastra + MCP; `@mastra/mcp` connects to the
  hosted Agent Registry MCP; x402 payment is a plain tool.
- Alternative rejected: bare script (faster but loses the "existing agent stack" story).

## R5. Store
- store.hfsp.cloud did not load on 2026-12-08 and has no public API yet → mock catalogue seeded in
  `packages/shared`. Path to production: point the catalogue/fulfilment adapter at the live store.
