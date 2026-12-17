# Trusted Checkout: Hackathon Pitch Scripts & Motion Storyboard

- **Target audience:** Concordium Trusted Agents Hackathon judges (Encode Club)
- **Two versions included:**
  1. **Elaborate Natural Flow Script** (556 words, synced to the in-deck presenter notes `N` key) — designed for smooth storytelling, clear transitions, and full context.
  2. **Stage-Safe 2-Minute Cutoff Script** (252 words, ~112 seconds) — synced to the in-deck presenter notes (`N` key) so you never get cut off by a hard 2:00 timer.

---

## Part 1: Elaborate Natural Spoken Script (556 words)

### Slide 1: Cover — A wallet is not permission. (`0:00 to 0:12`)
> Hi everyone. I'm Luis, and I'm building Trusted Checkout. Right now, AI agents are starting to get wallets so they can pay for things on their own. The problem is that giving an agent a funded wallet tells it how to pay, while leaving completely open what it is actually allowed to buy. Trusted Checkout is the authorization and evidence layer that sits right before payment.

### Slide 2: Interactive Hook 1 — Ten compliant orders. Zero budget left. (`0:12 to 0:28`)
*Click `Play sequence` once (auto-steps 0 -> 1 -> 2 -> 3) or press Space.*
> To make this concrete, take a simple illustrative example. You tell your agent to buy something if it costs under fifty euros. So it goes out and buys ten items at forty-nine euros each. Every single order followed your instruction, and yet four hundred ninety euros are gone. That is why Trusted Checkout checks the entire signed mandate, including cumulative budget, before any payment moves.

### Slide 3: Interactive Hooks 2 & 3 — Familiar supplier & broken receipt (`0:28 to 0:45`)
*Click `Play sequence` once or step through Atlas Data and Passport merge.*
> And two other things break just as easily. Suppose your agent has paid a supplier like Atlas Data twenty times, and today a lookalike shows up with the same name, the same logo, a cheaper price, and a different payout address. Then after the money leaves, finance has a transaction hash, engineering has a chat log, and nobody has a single record explaining why that purchase was approved.

### Slide 4: Solution — Concordium ID gate, mandate, and proof (`0:45 to 1:02`)
> So we built the full flow on Concordium. Before a store even shows a price, the owner proves eligibility with a Concordium ID zero-knowledge proof, storing zero personal data. Next, our trust router checks the owner's signed mandate and verifies every seller live against the Concordium Agent Registry by badge and pinned Agent Card hash. Every decision, allowed or blocked, gets hash-chained into an Accountability Passport anchored on chain.

### Slide 5: Working Testnet Demo — Verified. Blocked. Rerouted. Paid. Proven. (`1:02 to 1:25`)
> Here is that exact flow running live on Concordium testnet, buying mock eSIM codes under a fifty-CCD mandate. CheapSIM is the cheapest at five CCD, with no verified badge, so the router blocks it immediately. DriftMobile is registered and quotes seven CCD, then jumps to eleven at confirmation, so the policy engine rejects the price drift and reroutes. Atlas eSIM passes every check at eight CCD, settles through a store-sponsored x402 transfer, and anchors its Accountability Passport on chain.

### Slide 6: First Market & Moat (`1:25 to 1:43`)
> We tested the flow on mock eSIMs, and our first commercial buyers are agent apps already paying for APIs, data feeds, and browser capacity. What gives us a real moat against card rails is Concordium ID. Because an owner can prove adulthood with zero personal data stored, we can expand into lawful eighteen-plus gated commerce categories that Stripe restricts.

### Slide 7: Business Model & Mainnet Roadmap (`1:43 to 1:58`)
> Builders can start with our free local TypeScript SDK, and our proposed production subscription starts around three hundred dollars a month. Because v2 uses native Concordium primitives with zero custom smart contracts, teams can integrate in days. Over the next three quarters, we move from paid design partners to KMS custody, an independent security review, and a capped mainnet pilot.

### Slide 8: Builder — Luis Ploennig (`1:58 to 2:10`)
> Quick word on who is building this. I'm Luis Ploennig. I bring ten years across crypto payments and infrastructure at HFSP Labs, Pyminers, and Indacoin, model training for OpenAI and Feather AI, merged PRs into Hermes, and a win at the Amsterdam Colosseum Frontier Ideathon with Solana Superteam Netherlands.

### Slide 9: The Ask (`2:10 to 2:22`)
> Today we are looking for three paid design partners and Concordium grant support for production hardening, independent security review, and our mainnet pilot. We have the testnet flow. We're looking for three teams to use it for real purchases. Thank you.

---

## Part 2: Stage-Safe 2-Minute Cutoff Script (252 words, synced to deck `N` notes)

- **Slide 1 (`0:00–0:08`, 22w):** Hi everyone. I'm building Trusted Checkout, an authorization layer that controls what AI agents are allowed to buy before any payment moves.
- **Slide 2 (`0:08–0:21`, 33w):** Illustrative example. You tell your agent to buy under fifty euros. It buys ten at forty-nine. Every order follows your rule, and your budget is gone. Trusted Checkout checks the full mandate first.
- **Slide 3 (`0:21–0:34`, 30w):** Two more things break. A lookalike copies Atlas Data at a new payout address. After payment, finance holds a hash, engineering holds a chat log, and nobody holds the decision.
- **Slide 4 (`0:34–0:46`, 28w):** On Concordium, the owner proves eligibility with a zero-knowledge ID proof before any price appears, storing zero personal data. Our router checks CIS-8004 and writes an Accountability Passport.
- **Slide 5 (`0:46–1:06`, 39w):** Here it is live on testnet buying mock eSIMs. CheapSIM has no badge at five CCD and gets blocked. DriftMobile jumps from seven to eleven CCD and gets rerouted. Atlas passes at eight CCD, pays via x402, and anchors.
- **Slide 6 (`1:06–1:21`, 27w):** Our first buyers are agent apps paying for APIs, data, and browser capacity. Because Concordium ID proves adulthood privately, we also serve lawful eighteen-plus commerce Stripe restricts.
- **Slide 7 (`1:21–1:34`, 22w):** Proposed pricing starts around three hundred dollars a month. Next three quarters take us from paid pilots to security review and mainnet.
- **Slide 8 (`1:34–1:45`, 21w):** I'm Luis Ploennig. Ten years in crypto payments and infrastructure, model training for OpenAI and Feather AI, and merged Hermes PRs.
- **Slide 9 (`1:45–1:56`, 30w):** We want three paid design partners and grant support for security review and mainnet. We have the testnet flow. We're looking for three teams to use it for real purchases.

---

## Higgsfield / Motion Visual Storyboard (12 × 10-Second Blocks)
Clean light editorial motion graphics (`#FFFFFF` / `#F6F8FB` / `#2A5BF0` / `#067647`, silent visual backing for live narration):

| Block | Time | Slide / Beat | Visual Cue |
|---|---|---|---|
| 1 | 0:00-0:10 | Slide 1 + Slide 2 Step 0 | Trusted Checkout geometric mandate shield resolves on crisp white canvas; transitions into Hook 1 prompt. |
| 2 | 0:10-0:20 | Slide 2 Steps 1-3 | Ten payment chips cascade into the budget gauge (`€0 -> €490`), halted by the cobalt mandate gate. |
| 3 | 0:20-0:30 | Slide 3 Steps 0-2 | Duplicate `Atlas Data` merchant card fractures red; transitions to three separated receipt shards. |
| 4 | 0:30-0:40 | Slide 3 Step 3 + Slide 4 Left | Three shards lock into one emerald Accountability Passport; shifts to Concordium ID ZK gate before price. |
| 5 | 0:40-0:50 | Slide 4 Right + Slide 5 Intro | Flow completes through CIS-8004 Registry and x402 into live testnet eSIM run. |
| 6 | 0:50-1:00 | Slide 5 (CheapSIM + DriftMobile) | Top lane hits crimson stop barrier (`CheapSIM`); middle lane deflects amber (`DriftMobile`). |
| 7 | 1:00-1:10 | Slide 5 (Atlas + Passport) | Bottom lane clears cobalt gate into emerald settlement (`Atlas`) and on-chain anchor cube. |
| 8 | 1:10-1:20 | Slide 6 (First Market + 18+ Moat) | Modular API/data/browser blocks beside zero-knowledge privacy prism unlocking 18+ gated commerce. |
| 9 | 1:20-1:30 | Slide 7 (Pricing + Roadmap Start) | Ascending architectural plinths highlight Testnet Live and Q1 2027 Design Partners. |
| 10 | 1:30-1:40 | Slide 7 (Roadmap End) | Plinths ascend through Q2 2027 Security Review & Mainnet Pilot to Q3 2027+ Expansion. |
| 11 | 1:40-1:50 | Slide 8 (Builder) | Luis Ploennig WAIB Summit award portrait + Web3 & AI credentials. |
| 12 | 1:50-2:00 | Slide 9 (Ask + Close) | Compass seal resolves cleanly with the closing ask for three design partners. |
