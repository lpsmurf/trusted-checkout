# Runbook: from zero to a testnet purchase

All on Concordium **testnet**. Keys never leave your machine; never commit `*.export` or `.env`.

## 1. Accounts (Concordium Wallet for Web, set to Testnet)

| Role | Needs | Used as |
|---|---|---|
| Owner | testnet identity, test CCD (faucet) | registers the agent; proves eligibility |
| Store / sponsor | test CCD (pays agents' fees) | `X402_PAY_TO`, `FACILITATOR_ADDRESS` + key |
| Agent | the payment asset (CCD or a testnet PLT), **no CCD needed for fees** if paying in a PLT | `AGENT_WALLET` |

Export each account's keys from the wallet (Settings → Export private key → saves a `.export` file).
Faucet: wallet → account → Activity → Request CCD (once per account).

Payment asset: `X402_ASSET=CCD` works with faucet CCD. To show "no gas" cleanly, use a testnet PLT
(e.g. `USDR`/`EURR` if you can get a balance, or request your own PLT issuance).

## 2. Configure

```bash
pnpm install
cp .env.example .env   # fill X402_PAY_TO, FACILITATOR_ADDRESS/PRIVATE_KEY, X402_ASSET, AGENT_*
```

`FACILITATOR_PRIVATE_KEY`: the hex sign key from the store account's `.export` (`value.accountKeys.keys["0"].keys["0"].signKey`).

## 3. Deploy the store (gives the public URL for the Agent Card)

```bash
cd apps/store-api && vercel --prod      # root dir apps/store-api; set env vars in Vercel
```
Persistent spend log on Vercel: set `DATABASE_URL`/`DATABASE_AUTH_TOKEN` to a Turso (libSQL) database; otherwise it uses `/tmp` and resets.

## 4. Register the agent and get its badge

```bash
OWNER_WALLET=./owner.export AGENT_CARD_URL=https://<store>.vercel.app/agent-card.json pnpm register-agent
# writes apps/store-api/public/agent-card.json -> redeploy the store, then:
CHECK_ONLY=1 AGENT_BADGE=<badge> pnpm register-agent     # expect "badge_valid": true
```

## 5. Prove eligibility (owner)

Open `https://<store>/?badge=<badge>`, connect the wallet, approve the proof (18+, nationality not sanctioned).

## 6. Buy

```bash
STORE_URL=https://<store> AGENT_BADGE=<badge> AGENT_WALLET=./agent.export pnpm demo esim-eu-5gb
# or the LLM agent:
pnpm --filter @trusted-checkout/agent start "Buy me a 5 GB Europe eSIM, budget 10"
```
Expected: 402 → sponsored payment → 200 with a `TESTNET-` code and a CCDExplorer link; spend log shows the entry.
