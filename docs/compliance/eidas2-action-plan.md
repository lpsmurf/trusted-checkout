# European Digital Identity (eIDAS 2.0 / EUDI Wallet) Execution Pack

**Goal**: Make **Trusted Checkout** an officially recognized European trust and credential-verification layer under **eIDAS 2.0 (Regulation (EU) 2024/1183)**—starting in the **Netherlands**—without spending €500K+ upfront on standalone QTSP accreditation.

---

## Track 1: Technical Interoperability *(Started in Repo)*

- [x] **Pluggable `eudi-sd-jwt` Principal Verification Method** (`packages/shared/src/commerce.ts`, `packages/mandates/src/index.ts`).
- [x] **IETF SD-JWT VC (`OpenID4VP`) Verifier** (`packages/identity/src/eudi-wallet.ts`):
  - Verifies `ES256` / `EdDSA` issuer JWT signatures against a trusted EU Trusted List (EUTL) / QTSP key resolver.
  - Verifies selective-disclosure `_sd` SHA-256 digests (`age_over_18 === true`, non-sanctioned `issuing_country`).
  - Enforces holder Key Binding JWT (`kb+jwt`) with single-use `nonce`, `aud`, and `sd_hash`.
  - Stores **zero PII**—returns only a SHA-256 `proofHash`, `issuer`, `vct`, and statement label.
- [ ] **Next — NL Wallet Sandbox Integration**:
  - Connect `EudiSdJwtVerifier` to the official Dutch Ministry of the Interior open-source **NL Wallet** reference verifier (`https://github.com/MinBZK/nl-wallet`) and the EU **EUDI Wallet Reference Implementation** (`https://github.com/eu-digital-identity-wallet`).
  - Add an `OpenID4VP` QR / deep-link request endpoint to `apps/store-api` requesting **only** `age_over_18` (strict data minimization).

---

## Track 2: EU Legal Entity & Relying Party Registration (Netherlands)

eIDAS 2.0 Relying Party registration and national supervision require an **EU-established legal entity** (a BVI company cannot register as an EU trust service or Relying Party).

1. **Incorporate / designate an EU entity (Dutch BV in Amsterdam):**
   - Register at **KvK (Kamer van Koophandel)** with SBI codes covering software/trust-services middleware.
   - Keep **zero-PII** architecture documented in a formal **GDPR Data Protection Impact Assessment (DPIA)** (Trusted Checkout stores only SHA-256 proof hashes, never personal attributes).
2. **Register as an Official EUDI Wallet Relying Party (Netherlands):**
   - National supervisory body in the Netherlands: **RDI (Rijksinspectie Digitale Infrastructuur)** (`https://www.rdi.nl`).
   - Dutch EDI implementation program: **Logius / MinBZK EDI** (`https://edi.pleio.nl`).
   - Registration declaration:
     - **Purpose:** Privacy-preserving 18+ eligibility gating & delegated AI agent spending authorization for e-commerce / paid APIs.
     - **Requested Attributes (strictly minimized):** `age_over_18` (boolean) + optional `issuing_country` (checked against sanctions list in memory, never stored).
3. **Apply to EU Digital Identity Sandboxes / Pilots:**
   - Join the **Dutch EDI innovation sandbox** (MinBZK / Logius) and track **EU Digital Wallet Consortium (EWC)** / Large-Scale Pilot relying-party testing programs.

---

## Track 3: Partner with an Accredited EU QTSP for QEAA Agent Mandates

To make Trusted Checkout's **AI Agent Spending Mandates** (`urn:eu.europa.ec.eudi:qeaa:agent_mandate:1`) **legally recognized across all 27 EU Member States** as **Qualified Electronic Attestations of Attributes (QEAAs)**, partner with an existing accredited QTSP on the **EU Trusted List (EUTL)** instead of building a standalone QTSP from scratch:

| Candidate QTSP | HQ / Focus | Why They Fit Trusted Checkout |
|---|---|---|
| **Ubiqu** (`ubiqu.com`) | Netherlands | Dutch eIDAS / EUDI Wallet specialist building qualified remote signing & EUDI Wallet infrastructure. |
| **Cleverbase** (`cleverbase.com`) | Netherlands | Accredited Dutch QTSP (QES & qualified identity proofing) deeply embedded in the Dutch EDI ecosystem. |
| **Signicat** (`signicat.com`) | Europe / NL presence | Pan-European digital identity hub & QTSP with broad eID / EUDI Wallet Relying Party orchestration. |
| **KPN Trust Services** | Netherlands | Established Dutch QTSP for PKIoverheid / eIDAS qualified certificates & enterprise compliance. |
| **Namirial** (`namirial.com`) | EU (Italy/DACH/NL) | Major pan-European QTSP active in EUDI Wallet Large-Scale Pilots (POTENTIAL / EWC). |

### Ready-to-Send QTSP Partnership Outreach Email

> **Subject:** Partnership: Co-issuing eIDAS 2.0 QEAAs for AI Agent Spending Mandates (Trusted Checkout)
>
> Hi [Name / Partnerships Team],
>
> I'm Luis Ploennig, Founder of HFSP Labs in Amsterdam. We recently won **1st Place** at the Concordium Trusted Agents Hackathon with **Trusted Checkout** (https://trusted-checkout.hfsp.cloud · https://github.com/lpsmurf/trusted-checkout)—an open-source authorization, spending-mandate, and EU AI Act Article 12 audit layer for AI agents purchasing digital goods and APIs.
>
> We have just added **eIDAS 2.0 / EUDI Wallet (`OpenID4VP` + `SD-JWT VC`)** verification to our identity engine (requesting only `age_over_18` with zero PII stored), and we are preparing to register as an official EUDI Relying Party in the Netherlands ahead of the 2027 private-sector rollout.
>
> We are looking for an accredited EU **QTSP partner** to explore co-issuing **AI Agent Spending Mandates** (delegated purchasing authority / representation) as **eIDAS 2.0 QEAAs**—giving European merchants and enterprises legally recognized, cross-border proof of who authorized an AI agent to spend.
>
> Would you be open to a 20-minute introductory call in January to explore a pilot?
>
> Best regards,  
> **Luis Ploennig**  
> Founder, HFSP Labs · Amsterdam  
> `info@hfsp.xyz` · https://trusted-checkout.hfsp.cloud
