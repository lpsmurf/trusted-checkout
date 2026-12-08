# Demo video script (target 2:45, hard limit 3:00)

Record at 1080p. Two windows side by side: browser (buyer page + CCDExplorer) on the left, terminal on the right.
Before recording: agent registered, store deployed, owner wallet on Testnet with the identity, terminal font large.
Fallback if testnet misbehaves on the day: record the same beats with `pnpm mock-store` / `pnpm mock-demo`,
and say "simulated" out loud (the page shows a MOCK MODE banner).

| Time | Screen | Say (roughly) |
|---|---|---|
| 0:00–0:20 | Title slide or README top | "Agents can pay now. Merchants still can't tell whether a real, eligible adult stands behind an agent. Trusted Checkout fixes that on Concordium." |
| 0:20–0:45 | Agent Registry app / `CHECK_ONLY=1 pnpm register-agent` output, then the registration tx on CCDExplorer | "Our shopping agent is registered in the Concordium Agent Registry. Its badge checks out: active, card hash matches what's on chain." |
| 0:45–1:00 | Terminal: `pnpm demo esim-eu-5gb` with a fresh agent, or curl, showing 403 `eligibility_missing` | "The store refuses before it even shows a price. The owner hasn't proven anything yet." |
| 1:00–1:30 | Buyer page → Prove eligibility → wallet popup → green grant | "The owner proves two things with Concordium ID: over 18, and not a national of a sanctioned country. Zero knowledge: the store keeps a hash and an expiry, not a birth date or a passport." |
| 1:30–2:10 | Terminal: Mastra agent, `"Buy me a 5 GB Europe eSIM, budget 10"` → 402 → payment → `TESTNET-ESIM-…` code + explorer link | "The agent asks to buy, gets HTTP 402, pays over x402 on Concordium, and the store sponsors the fee, so the agent never needs gas." |
| 2:10–2:25 | Click the explorer link: the transfer on testnet | "Here it is on chain." |
| 2:25–2:40 | Buyer page spend log: refused rows + allowed row with tx link; then a second buy refused with `spend_cap_exceeded` | "Every attempt, allowed or refused, is in a per-agent spend log with the transaction hash. Caps hold." |
| 2:40–2:55 | README "Path to production" | "To ship: mainnet registry, a regulated stablecoin PLT, the live HFSP store catalogue, and a maintained sanctions list." |

Keep cuts tight; the 402 → code moment is the money shot, so let it breathe.
