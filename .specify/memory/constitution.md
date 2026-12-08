<!--
Sync Impact Report
- Version: 0.0.0 -> 1.0.0 (initial ratification)
- Principles added: I-VI
- Sections added: Hackathon Constraints, Development Workflow, Governance
- Templates: plan-template.md Constitution Check uses these principles as gates (no template edits needed)
-->
# Trusted Checkout Constitution

## Core Principles

### I. Testnet Only, Real Rails
All on-chain activity runs on Concordium **testnet**. No mocked chain calls in the demo path:
agent registration, badge resolution and x402 settlement MUST hit testnet so every claim can be
checked on CCDExplorer. Mocks are allowed only for the merchant catalogue and fulfilment codes.

### II. No Personal Data at Rest
The store MUST NOT store or log personal identity attributes (date of birth, nationality, name,
document data). It stores only: proof hashes, the verified statement that was satisfied, the
agent's badge/token address, and expiry times. Privacy claims in docs and video MUST match this
exactly (no "fully anonymous" overclaims: account addresses are visible on chain).

### III. Gate Before Price (NON-NEGOTIABLE)
No price, payment requirement or fulfilment is returned to an agent unless BOTH hold:
1. the agent's Verified by Concordium badge resolves to an Active CIS-8004 agent whose Agent Card
   hash matches the on-chain `metadata_hash`, and
2. a valid, unexpired eligibility grant exists for that agent (owner proved age >= 18 and
   nationality not in the sanctions set).
Failures return 403 with a machine-readable reason.

### IV. Every Sale Leaves a Record
Each order attempt (allowed or refused) appends a spend-log entry: agent, order, amount, asset,
tx hash (if paid), proof hash, decision, timestamp. The log is append-only and queryable per agent,
supporting EU AI Act Article 12 style record keeping.

### V. Users Never Touch Gas
Agents pay in a Protocol-Level Token via x402; the CCD transaction fee is paid by a sponsor
(the x402 facilitator or our own sponsor service). No step in the demo asks the agent or owner to
hold CCD for fees.

### VI. Thin Vertical Slice First
Deadline beats polish. Build the end-to-end path (register -> prove -> order -> 402 -> pay -> log)
before any UI polish, extra products or stretch goals. Every milestone ends with a working commit
on `main`.

## Hackathon Constraints

- Deadline: Wednesday 9 December 2026, 23:59 UTC (Encode Club, Concordium Trusted Agents).
- Required deliverables: description, public repo, demo video <= 3 min, CCDExplorer link,
  path to production.
- Stack: TypeScript (Node 22), pnpm workspaces, Mastra for the agent, Express for the store API,
  Next.js for the buyer web app, `@concordium/web-sdk`, `@x402/concordium`, SQLite for the log.
- Hosting: Vercel. Secrets only in environment variables; `.env.example` documents every key.

## Development Workflow

- Spec Kit flow: constitution -> specify -> plan -> tasks -> implement, all artifacts in `specs/`.
- One short-lived branch per milestone (M0-M5), merged to `main` via PR.
- Each PR states which principle(s) it touches; any principle violation is recorded in the plan's
  Complexity Tracking table with a reason.
- Smoke test before merge: the end-to-end script (`pnpm demo`) must pass against testnet.

## Governance

This constitution overrides other practices in the repo. Amendments require a note in the PR
description and a version bump (MAJOR for removed/redefined principles, MINOR for additions,
PATCH for wording). Runtime guidance for agents lives in `CLAUDE.md`.

**Version**: 1.0.0 | **Ratified**: 2026-12-08 | **Last Amended**: 2026-12-08
