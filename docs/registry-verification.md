# Agent Registry verification (9 Dec 2026, 17:55 UTC)

Read-only checks run against the hosted **Concordium Agent Registry MCP server** (`https://agent-registry-mcp.concordium.com/mcp`, server `concordium-agent-registry-mcp` 0.1.0), network `testnet`, contract CIS-8004 `12802.0`.

| MCP tool | Result |
|---|---|
| `check_badge` (`JyP9Twictrjsu9cE8DdaH`) | `badge_valid: true`, `issues: []`; all 15 checks true (agent found, active, card fetched, hash matches on chain, badge well formed, token address / owner / contracts match, extension conformant, verify URL matches) |
| `agent_by_token_address` | token id 2051, owner `3psD65ouCpQPFATLbgCbuthkV1d1TKwKVqkkb85XpJeaF35A2s`, status Active, registered 2026-12-09T00:17:49Z |
| `verify_agent_card` (2051) | fetched `agent-card.json` (HTTP 200, 2579 bytes), SHA-256 `8be0050a…b480ee` = on-chain hash |
| `is_active` (2051) | exists, Active |
| `agents_by_owner` / `check_account_badges` (owner) | 1 agent, 1 valid badge, 0 invalid |
| `agent_history` (2051) | `Mint`, `Registered`, `AgentWalletSet` in tx `04076fc3…`; `URIUpdated` (current card URI + hash) in tx `6dabed28…` |
| `get_agent_wallet` (2051) | `4cPVgs…` (the agent account), bound in [90fb82ea68f0…](https://ccdexplorer.io/testnet/transaction/90fb82ea68f0f544104c02441609755d8546c514073e45c9a49d45d9e0b87659) |

Payment check on CCDExplorer: v2 payment `c453a7c4…` was sent by account index 20771 (`4cPVgsgr…gQVSdnea`, the agent account declared in the Agent Card) and sponsored by index 20770 (`37rqyzsR…D6PydnHE`, the store), 8 CCD.

**Agent wallet.** The on-chain `agent_wallet` of #2051 was bound to the agent account `4cPVgs…` in [90fb82ea68f0…](https://ccdexplorer.io/testnet/transaction/90fb82ea68f0f544104c02441609755d8546c514073e45c9a49d45d9e0b87659).
