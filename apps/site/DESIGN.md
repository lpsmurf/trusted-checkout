# Trusted Checkout site: design system

The site borrows the calm visual language of concordium.com (light, lots of white space, one blue accent, pill buttons, soft rounded cards) and uses its own brand, Trusted Checkout by HFSP Labs. No Concordium logo, wordmark, image or text is used. The only Concordium mention is the plain text "Built on Concordium".

## Tokens

All tokens live in `src/index.css` under `@theme`, so Tailwind classes such as `text-ink-2`, `bg-tint` and `border-hairline` map to them.

| Token | Value | Use |
|---|---|---|
| Background | `#FFFFFF`, alternate sections `#F6F8FB` | light scheme only |
| Ink | `#101828` text, `#475467` secondary, `#D0D5DD` hairlines | |
| Accent | `#2A5BF0`, hover `#1F47C7` | buttons, links, focus rings, the glyph |
| Accent tint | `#E8EFFF` fill, `#C9D8FF` border | active step, highlighted nodes |
| REAL | `#067647` on `#ECFDF3` | same meaning as the dashboard |
| SIMULATED | `#B54708` on `#FFFAEB` | |
| Refused | `#B42318` on `#FEF3F2` | reason codes such as SELLER_NOT_VERIFIED |
| Headings | Plus Jakarta Sans 600 and 700, tracking -0.02em | H1 40 to 62 px, H2 32 to 44 px |
| Body | Inter 400 and 500, 16 to 18 px, line height 1.6 | |
| Mono | JetBrains Mono, ligatures off | hashes, commands, reason codes |
| Radius | cards 16 px, inputs 12 px, buttons fully round | |
| Spacing | 4 px base, sections 72 px mobile and 112 px desktop | |
| Shadows | none, 1 px hairline borders instead | |

Fonts are self-hosted through `@fontsource`.

## Layout

Max width 1200 px with 20 px gutters on mobile and 32 px from 768 px. Headings are left aligned. Two-column blocks are asymmetric (for example 1.25 to 1 in the hero, 17 rem to the rest in the flow). Real data and real hashes are the imagery. There are no stock photos or illustrations.

## Components

| Component | Source | Where |
|---|---|---|
| Threads | React Bits | hero background on `/`, the only WebGL effect on the site |
| DecryptedText | React Bits | every transaction and chain hash |
| CountUp | React Bits | the numbers under the proof table |
| AnimatedList | React Bits | the 24-event audit log, restyled flat through its CSS variables |
| SpotlightCard | React Bits | the three audience cards, in an asymmetric 7, 5 and 8 column grid |
| Tabs | SmoothUI | the three tutorial tabs |
| Accordion | SmoothUI | FAQ |
| Button Copy | SmoothUI | copy buttons on commands and the submission text |
| Tag | own | REAL, SIMULATED, REFUSED status pills |
| Hash | own | DecryptedText plus a CCDExplorer testnet link |
| Architecture diagram | own | inline SVG with one dot moving along the payment path |

Vendored files and their upstream commits are listed in `src/vendor/VENDORED.md`.

## Motion

Motion carries meaning only: the step that is active in the scroll-linked flow, hashes that resolve when they enter the view, counts, the audit events arriving and the dot on the payment path. With `prefers-reduced-motion: reduce` the hero shows static SVG lines in place of WebGL, the flow becomes a plain list, the diagram dot stays still, and the vendored components skip their animations.

## Live data

`src/lib/run.ts` fetches `https://trusted-checkout-store.vercel.app/dashboard/run.json` with a 4 second timeout. If the request fails, the site uses `src/data/run.json`, a copy of `apps/store-api/public/dashboard/run.json` taken at build time. The label next to the data says "Live from the testnet store" or "Snapshot from" and the run date. Copy that depends on a run's mode (paid, anchored) changes when a run is SIMULATED.

## Writing rules

No em or en dashes, semicolons, bullet dots, vertical bars or arrows in copy. No contrast framing, no framing openers and no hype words. Plain words and real numbers. Every claim comes from the README, `docs/SUBMISSION.md`, `docs/architecture.md`, `docs/RUNBOOK.md` or `docs/payroll.md`, and anything SIMULATED is labelled SIMULATED. The terminal output on `/tutorial` is copied verbatim from a real offline run, so it keeps the CLI's own symbols.

## Deck

`/deck/1` to `/deck/10`. Slides are drawn on a 1280 by 720 stage that scales to the window. The print stylesheet prints every slide on its own 16:9 page, and `public/trusted-checkout-deck.pdf` is that print, made with Playwright from the built site.
