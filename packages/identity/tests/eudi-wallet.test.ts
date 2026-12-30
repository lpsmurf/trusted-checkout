import { createHash, generateKeyPairSync, sign as cryptoSign, type KeyObject } from "node:crypto";
import { describe, it, expect } from "vitest";
import { EudiSdJwtVerifier } from "../src/index.js";

const NOW = new Date("2026-12-30T10:00:00.000Z");
const NOW_SEC = Math.floor(NOW.getTime() / 1000);
const AUD = "https://trusted-checkout-store.vercel.app";
const ISS = "https://pid.edi.overheid.nl";

function signEs256Jwt(header: Record<string, unknown>, payload: Record<string, unknown>, privateKey: KeyObject): string {
  const h = Buffer.from(JSON.stringify(header)).toString("base64url");
  const p = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const sig = cryptoSign("sha256", Buffer.from(`${h}.${p}`, "ascii"), { key: privateKey, dsaEncoding: "ieee-p1363" });
  return `${h}.${p}.${sig.toString("base64url")}`;
}

function makeDisclosure(salt: string, key: string, value: unknown): { encoded: string; digest: string } {
  const encoded = Buffer.from(JSON.stringify([salt, key, value])).toString("base64url");
  const digest = createHash("sha256").update(encoded, "ascii").digest("base64url");
  return { encoded, digest };
}

function buildTestPresentation(opts: {
  issuerPriv: KeyObject;
  holderPriv: KeyObject;
  holderPubJwk: Record<string, unknown>;
  ageOver18?: boolean;
  country?: string;
  nonce?: string;
  aud?: string;
  exp?: number;
  vct?: string;
}) {
  const dAge = makeDisclosure("salt-age-1", "age_over_18", opts.ageOver18 ?? true);
  const dCountry = makeDisclosure("salt-ctry-1", "issuing_country", opts.country ?? "NL");
  const issuerJwt = signEs256Jwt(
    { alg: "ES256", typ: "vc+sd-jwt", kid: "nl-pid-2026" },
    {
      iss: ISS,
      vct: opts.vct ?? "urn:eu.europa.ec.eudi:pid:1",
      iat: NOW_SEC - 60,
      exp: opts.exp ?? NOW_SEC + 3600,
      _sd_alg: "sha-256",
      _sd: [dAge.digest, dCountry.digest],
      cnf: { jwk: opts.holderPubJwk },
    },
    opts.issuerPriv
  );
  const sdJwtWithoutKb = `${issuerJwt}~${dAge.encoded}~${dCountry.encoded}~`;
  const sdHash = createHash("sha256").update(sdJwtWithoutKb, "ascii").digest("base64url");
  const kbJwt = signEs256Jwt(
    { alg: "ES256", typ: "kb+jwt" },
    { iat: NOW_SEC, aud: opts.aud ?? AUD, nonce: opts.nonce ?? "challenge-nonce-1", sd_hash: sdHash },
    opts.holderPriv
  );
  return `${sdJwtWithoutKb}${kbJwt}`;
}

describe("EudiSdJwtVerifier (eIDAS 2.0 / EUDI Wallet)", () => {
  const issuer = generateKeyPairSync("ec", { namedCurve: "P-256" });
  const holder = generateKeyPairSync("ec", { namedCurve: "P-256" });
  const holderPubJwk = holder.publicKey.export({ format: "jwk" }) as Record<string, unknown>;

  const verifier = new EudiSdJwtVerifier({
    expectedAudience: AUD,
    mode: "SIMULATED",
    keyResolver: {
      async resolveKey(iss) {
        return iss === ISS ? issuer.publicKey : null;
      },
    },
  });

  it("verifies a valid EUDI SD-JWT VC with ES256 issuer + holder Key Binding JWT and returns zero PII", async () => {
    const pres = buildTestPresentation({ issuerPriv: issuer.privateKey, holderPriv: holder.privateKey, holderPubJwk });
    const res = await verifier.verify(pres, "challenge-nonce-1", NOW);
    expect(res.ok).toBe(true);
    expect(res.method).toBe("eudi-sd-jwt");
    expect(res.issuer).toBe(ISS);
    expect(res.proofHash).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(res)).not.toContain("NL");
    expect(JSON.stringify(res)).not.toContain("salt-age-1");
  });

  it("rejects under-18, sanctioned countries, wrong nonce, expired credentials, and untrusted issuers", async () => {
    const under18 = buildTestPresentation({ issuerPriv: issuer.privateKey, holderPriv: holder.privateKey, holderPubJwk, ageOver18: false });
    expect((await verifier.verify(under18, "challenge-nonce-1", NOW)).reason).toBe("age_over_18_not_proven");

    const sanctioned = buildTestPresentation({ issuerPriv: issuer.privateKey, holderPriv: holder.privateKey, holderPubJwk, country: "RU" });
    expect((await verifier.verify(sanctioned, "challenge-nonce-1", NOW)).reason).toBe("sanctioned_country");

    const valid = buildTestPresentation({ issuerPriv: issuer.privateKey, holderPriv: holder.privateKey, holderPubJwk });
    expect((await verifier.verify(valid, "wrong-nonce", NOW)).reason).toBe("kb_nonce_mismatch");

    const expired = buildTestPresentation({ issuerPriv: issuer.privateKey, holderPriv: holder.privateKey, holderPubJwk, exp: NOW_SEC - 1 });
    expect((await verifier.verify(expired, "challenge-nonce-1", NOW)).reason).toBe("credential_expired");

    const wrongIssuerKey = generateKeyPairSync("ec", { namedCurve: "P-256" });
    const forged = buildTestPresentation({ issuerPriv: wrongIssuerKey.privateKey, holderPriv: holder.privateKey, holderPubJwk });
    expect((await verifier.verify(forged, "challenge-nonce-1", NOW)).reason).toBe("invalid_es256_signature");
  });
});
