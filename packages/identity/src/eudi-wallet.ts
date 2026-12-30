import { createHash, createPublicKey, verify as cryptoVerify, type JsonWebKey, type KeyObject } from "node:crypto";
import { canonicalJson, type IntegrationMode } from "@trusted-checkout/shared";

/** Default eIDAS 2.0 / EUDI Wallet Verifiable Credential Types accepted for age/eligibility gating. */
export const DEFAULT_EUDI_VCTS: readonly string[] = [
  "urn:eu.europa.ec.eudi:pid:1",
  "urn:eu.europa.ec.eudi:age_verification:1",
  "urn:eu.europa.ec.eudi:qeaa:agent_mandate:1",
];

export interface EudiVerificationResult {
  ok: boolean;
  method: "eudi-sd-jwt";
  mode: IntegrationMode;
  issuer: string | null;
  vct: string | null;
  statement: string;
  /** SHA-256 hash of non-PII verification metadata (never stores raw disclosures or personal attributes). */
  proofHash: string | null;
  reason?: string;
}

export interface EudiIssuerKeyResolver {
  /** Resolves a trusted EU Trusted List / QTSP public key for `(iss, kid)`. Returns null if untrusted. */
  resolveKey(iss: string, kid?: string): Promise<KeyObject | JsonWebKey | null>;
}

export interface EudiVerifierOptions {
  /** Resolves trusted EU PID / QTSP issuer keys (fails closed if null). */
  keyResolver: EudiIssuerKeyResolver;
  /** Expected OpenID4VP audience (`aud` in Key Binding JWT), e.g. Relying Party origin. */
  expectedAudience: string;
  /** Allowed Verifiable Credential Types (`vct`). Defaults to DEFAULT_EUDI_VCTS. */
  allowedVcts?: readonly string[];
  /** ISO 3166-1 alpha-2 country codes rejected if disclosed in `issuing_country` or `nationality`. */
  sanctionedCountries?: readonly string[];
  /** Require holder Key Binding JWT (`kb+jwt`) with matching nonce & sd_hash. Default: true. */
  requireKeyBinding?: boolean;
  /** Integration mode label (`REAL` for live EUTL/QTSP keys, `SIMULATED` for local fixtures). */
  mode?: IntegrationMode;
}

function b64urlToBuf(input: string): Buffer {
  const pad = input.length % 4 === 0 ? "" : "=".repeat(4 - (input.length % 4));
  return Buffer.from(input.replace(/-/g, "+").replace(/_/g, "/") + pad, "base64");
}

function sha256B64url(input: string): string {
  return createHash("sha256").update(input, "ascii").digest("base64url");
}

function parseJsonSegment(b64: string): Record<string, unknown> | null {
  try {
    const parsed = JSON.parse(b64urlToBuf(b64).toString("utf8"));
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

function toKeyObject(key: KeyObject | JsonWebKey): KeyObject {
  return typeof (key as KeyObject).asymmetricKeyType === "string"
    ? (key as KeyObject)
    : createPublicKey({ key: key as JsonWebKey, format: "jwk" });
}

function verifyJwtSignature(jwt: string, key: KeyObject | JsonWebKey): { ok: boolean; header?: Record<string, unknown>; payload?: Record<string, unknown>; reason?: string } {
  const parts = jwt.split(".");
  if (parts.length !== 3) return { ok: false, reason: "malformed_jwt" };
  const [hB64, pB64, sB64] = parts as [string, string, string];
  const header = parseJsonSegment(hB64);
  const payload = parseJsonSegment(pB64);
  if (!header || !payload) return { ok: false, reason: "invalid_jwt_json" };

  const alg = String(header.alg ?? "");
  const signingInput = Buffer.from(`${hB64}.${pB64}`, "ascii");
  const sig = b64urlToBuf(sB64);
  const keyObj = toKeyObject(key);

  try {
    if (alg === "ES256") {
      const ok = cryptoVerify("sha256", signingInput, { key: keyObj, dsaEncoding: "ieee-p1363" }, sig);
      return ok ? { ok: true, header, payload } : { ok: false, reason: "invalid_es256_signature" };
    }
    if (alg === "EdDSA") {
      const ok = cryptoVerify(null, signingInput, keyObj, sig);
      return ok ? { ok: true, header, payload } : { ok: false, reason: "invalid_eddsa_signature" };
    }
    return { ok: false, reason: `unsupported_jwt_alg:${alg}` };
  } catch (e) {
    return { ok: false, reason: `jwt_verify_error:${(e as Error).message}` };
  }
}

/**
 * Verifies an eIDAS 2.0 / EUDI Wallet SD-JWT VC presentation (`OpenID4VP` selective disclosure).
 * Enforces Constitution Principle II: verifies `age_over_18 === true` and non-sanctioned country
 * in memory and returns only a SHA-256 `proofHash` + statement label (zero PII retained).
 */
export class EudiSdJwtVerifier {
  readonly mode: IntegrationMode;
  private readonly allowedVcts: readonly string[];
  private readonly sanctioned: Set<string>;
  private readonly requireKeyBinding: boolean;

  constructor(private readonly opts: EudiVerifierOptions) {
    this.mode = opts.mode ?? "REAL";
    this.allowedVcts = opts.allowedVcts ?? DEFAULT_EUDI_VCTS;
    this.sanctioned = new Set((opts.sanctionedCountries ?? ["BY", "CU", "IR", "KP", "RU", "SY"]).map((c) => c.toUpperCase()));
    this.requireKeyBinding = opts.requireKeyBinding ?? true;
  }

  async verify(sdJwtPresentation: string, expectedNonce: string, now: Date = new Date()): Promise<EudiVerificationResult> {
    const statement = `age>=18;eudi-sd-jwt;not-in:${[...this.sanctioned].sort().join(",")}`;
    const fail = (reason: string, issuer: string | null = null, vct: string | null = null): EudiVerificationResult => ({
      ok: false,
      method: "eudi-sd-jwt",
      mode: this.mode,
      issuer,
      vct,
      statement,
      proofHash: null,
      reason,
    });

    if (!sdJwtPresentation || typeof sdJwtPresentation !== "string" || !sdJwtPresentation.includes("~")) {
      return fail("malformed_sd_jwt");
    }

    const segments = sdJwtPresentation.split("~");
    const issuerJwt = segments[0] ?? "";
    const lastSeg = segments[segments.length - 1] ?? "";
    const hasKbJwt = lastSeg.length > 0 && lastSeg.split(".").length === 3;
    const disclosures = (hasKbJwt ? segments.slice(1, -1) : segments.slice(1)).filter((d) => d.length > 0);
    const kbJwt = hasKbJwt ? lastSeg : null;

    // Peek unverified issuer & kid only to look up the trusted public key from the allowlist.
    const rawParts = issuerJwt.split(".");
    if (rawParts.length !== 3) return fail("malformed_issuer_jwt");
    const rawHeader = parseJsonSegment(rawParts[0]!);
    const rawPayload = parseJsonSegment(rawParts[1]!);
    const iss = typeof rawPayload?.iss === "string" ? rawPayload.iss : null;
    const kid = typeof rawHeader?.kid === "string" ? rawHeader.kid : undefined;
    if (!iss) return fail("missing_issuer");

    const issuerKey = await this.opts.keyResolver.resolveKey(iss, kid);
    if (!issuerKey) return fail("untrusted_eudi_issuer", iss);

    const verified = verifyJwtSignature(issuerJwt, issuerKey);
    if (!verified.ok || !verified.payload) return fail(verified.reason ?? "issuer_sig_invalid", iss);
    const payload = verified.payload;

    const vct = typeof payload.vct === "string" ? payload.vct : null;
    if (!vct || !this.allowedVcts.includes(vct)) return fail("unsupported_vct", iss, vct);

    const nowSec = Math.floor(now.getTime() / 1000);
    if (typeof payload.exp === "number" && payload.exp <= nowSec) return fail("credential_expired", iss, vct);
    if (typeof payload.nbf === "number" && payload.nbf > nowSec) return fail("credential_not_yet_valid", iss, vct);

    // Verify every selective disclosure digest is committed inside `_sd`.
    const sdList = Array.isArray(payload._sd) ? payload._sd.filter((x): x is string => typeof x === "string") : [];
    const sdSet = new Set(sdList);
    const disclosedClaims: Record<string, unknown> = {};

    for (const disc of disclosures) {
      const digest = sha256B64url(disc);
      if (!sdSet.has(digest)) return fail("unanchored_disclosure", iss, vct);
      try {
        const parsed = JSON.parse(b64urlToBuf(disc).toString("utf8"));
        if (!Array.isArray(parsed) || parsed.length !== 3 || typeof parsed[1] !== "string") {
          return fail("malformed_disclosure", iss, vct);
        }
        disclosedClaims[parsed[1]] = parsed[2];
      } catch {
        return fail("malformed_disclosure", iss, vct);
      }
    }

    const ageOver18 = disclosedClaims.age_over_18 ?? payload.age_over_18;
    if (ageOver18 !== true) return fail("age_over_18_not_proven", iss, vct);

    const country = disclosedClaims.issuing_country ?? disclosedClaims.nationality ?? payload.issuing_country;
    if (typeof country === "string" && this.sanctioned.has(country.toUpperCase())) {
      return fail("sanctioned_country", iss, vct);
    }

    if (this.requireKeyBinding) {
      if (!kbJwt) return fail("missing_key_binding_jwt", iss, vct);
      const cnf = payload.cnf as { jwk?: JsonWebKey } | undefined;
      if (!cnf?.jwk) return fail("missing_holder_cnf_jwk", iss, vct);

      const kbCheck = verifyJwtSignature(kbJwt, cnf.jwk);
      if (!kbCheck.ok || !kbCheck.payload || !kbCheck.header) {
        return fail(kbCheck.reason ?? "invalid_kb_jwt", iss, vct);
      }
      if (kbCheck.header.typ !== "kb+jwt") return fail("invalid_kb_typ", iss, vct);
      if (kbCheck.payload.nonce !== expectedNonce) return fail("kb_nonce_mismatch", iss, vct);
      if (kbCheck.payload.aud !== this.opts.expectedAudience) return fail("kb_audience_mismatch", iss, vct);

      const sdJwtWithoutKb = `${segments.slice(0, -1).join("~")}~`;
      const expectedSdHash = sha256B64url(sdJwtWithoutKb);
      if (kbCheck.payload.sd_hash !== expectedSdHash) return fail("kb_sd_hash_mismatch", iss, vct);
    }

    // Store ONLY a SHA-256 hash of non-PII presentation metadata (Constitution Principle II).
    const presentationDigest = createHash("sha256").update(sdJwtPresentation, "utf8").digest("hex");
    const proofHash = createHash("sha256")
      .update(canonicalJson({ method: "eudi-sd-jwt", iss, vct, statement, presentationDigest }))
      .digest("hex");

    return {
      ok: true,
      method: "eudi-sd-jwt",
      mode: this.mode,
      issuer: iss,
      vct,
      statement,
      proofHash,
    };
  }
}
