# Trusted Checkout Hackathon Pitch Deck

Runnable, zero-dependency HTML presentation for a two-minute spoken pitch of Trusted Checkout, styled to match `apps/site/DESIGN.md`.

## Run locally

From the repository root:

```bash
python3 -m http.server 4173 --directory pitch
```

Then open `http://localhost:4173` in Chrome, Safari, or Firefox.

You can also open `pitch/index.html` directly via a local server (`npx serve pitch`).

## Keyboard shortcuts

- `Right Arrow`, `Space`, or `PageDown`: Next reveal step or slide
- `Left Arrow` or `PageUp`: Previous reveal step or slide
- `N`: Toggle presenter notes drawer (elaborate natural spoken script across Slides 1 to 9)
- `F`: Toggle fullscreen
- `R` or `Home`: Restart from Slide 1
- `End`: Jump to Appendix (honest limits and sources)

## Run automated tests

```bash
node --test pitch/deck.test.mjs
```

## Companion spoken script

See [SCRIPT.md](./SCRIPT.md) for the timed two-minute spoken script and click cues.
