# Demo video script (target 2:50, hard limit 3:00)

Record at 1080p. Left: browser (dashboard `/dashboard/`, CCDExplorer). Right: terminal, large font.
Before recording: real run done (`npm run demo` with REGISTRY_MODE/SETTLEMENT_MODE/ANCHOR_MODE=real), dashboard published and deployed, explorer tabs open.
Say "simulated" out loud for anything the dashboard labels SIMULATED.

| Time | Screen | Say (roughly) |
|---|---|---|
| 0:00–0:20 | README title | "An agent registry proves an agent exists. It doesn't prove it's allowed to spend your money, or that the seller is honest. Trusted Checkout is the trust and authorization layer for autonomous commerce on Concordium." |
| 0:20–0:40 | Dashboard: Principal + Mandate cards | "The owner proved with Concordium ID that they're an adult from a non-sanctioned country, zero knowledge, nothing stored but a hash. They gave the agent a mandate: 20 CCD per purchase, 50 total, eSIMs and airtime, verified sellers only, no price changes, a human above 15." |
| 0:40–1:10 | Terminal: `npm run demo`, scroll to the providers | "The agent, registered in the Concordium Agent Registry, asks three sellers for a Europe eSIM." Point at the buyer badge line and the integration labels. |
| 1:10–1:35 | Dashboard: providers table | "CheapSIM is cheapest, but it isn't verified: blocked. DriftMobile quoted 7, then asked 11 right before payment: rejected and rerouted. Atlas eSIM: verified, 8 CCD, inside the mandate." |
| 1:35–2:05 | Dashboard: state machine + settlement; click the tx link | "Policy approves. Atlas answers HTTP 402, the agent pays over x402 on Concordium, and the store sponsors the fee, so the agent never holds gas. Here's the transfer on CCDExplorer. Delivery comes back and only its hash is kept." |
| 2:05–2:35 | Dashboard: audit chain, passport, anchor link; terminal `npm run audit:tamper-test` | "Every decision is a hash-chained audit event. The Accountability Passport answers who, what, why and proof. The chain head is anchored on testnet and read back. Edit one old event and verification fails." |
| 2:35–3:00 | README "Mainnet plan" | "To ship: register sellers on the mainnet registry, a regulated stablecoin PLT, managed keys for the sponsor, and onboarding for digital-goods merchants. Verified. Blocked. Rerouted. Paid. Proven." |

Fallback: if testnet misbehaves while recording, use the offline run (everything labelled SIMULATED on screen) and show the earlier real explorer links from the README.
