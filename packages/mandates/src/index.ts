import { createPrivateKey, createPublicKey, sign as cryptoSign, verify as cryptoVerify } from "node:crypto";
import { hashCanonical } from "@trusted-checkout/shared";
import type { ChainId, Mandate, MandateSignature, MerchantCategory, PrincipalVerificationMethod } from "@trusted-checkout/shared";

export const MERCHANT_CATEGORIES: readonly MerchantCategory[] = ["esim", "airtime", "gift_card", "paid_api"];
export const SUPPORTED_CHAINS: readonly ChainId[] = ["concordium", "solana"];
export const PRINCIPAL_VERIFICATION_METHODS: readonly PrincipalVerificationMethod[] = [
  "concordium-id-zk",
  "solana-attestation",
  "eudi-sd-jwt",
  "none",
];

export type MandateValidation = { ok: true; mandate: Mandate } | { ok: false; errors: string[] };
export type MandateStatus = "active" | "expired" | "revoked" | "not_yet_valid";
export type SignatureCheck = { ok: true } | { ok: false; reason: string };

export interface SignedRevocation {
  mandateId: string;
  mandateHash: string;
  revokedAt: string;
  signature: MandateSignature;
}

const BASE58_ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
const BASE58_MAP = new Map([...BASE58_ALPHABET].map((c, i) => [c, i]));
const ED25519_SPKI_PREFIX = Buffer.from("302a300506032b6570032100", "hex");
const ED25519_PKCS8_PREFIX = Buffer.from("302e020100300506032b657004220420", "hex");

export function encodeBase58(bytes: Uint8Array): string {
  if (bytes.length === 0) return "";
  let zeros = 0;
  while (zeros < bytes.length && bytes[zeros] === 0) zeros++;
  const digits = [0];
  for (let i = zeros; i < bytes.length; i++) {
    let carry = bytes[i]!;
    for (let j = 0; j < digits.length; j++) {
      carry += digits[j]! << 8;
      digits[j] = carry % 58;
      carry = (carry / 58) | 0;
    }
    while (carry > 0) {
      digits.push(carry % 58);
      carry = (carry / 58) | 0;
    }
  }
  let out = "1".repeat(zeros);
  for (let i = digits.length - 1; i >= 0; i--) out += BASE58_ALPHABET[digits[i]!]!;
  return out;
}

export function decodeBase58(str: string): Uint8Array | null {
  if (!str || typeof str !== "string") return null;
  let zeros = 0;
  while (zeros < str.length && str[zeros] === "1") zeros++;
  const bytes = [0];
  for (let i = zeros; i < str.length; i++) {
    const val = BASE58_MAP.get(str[i]!);
    if (val === undefined) return null;
    let carry = val;
    for (let j = 0; j < bytes.length; j++) {
      carry += bytes[j]! * 58;
      bytes[j] = carry & 0xff;
      carry >>= 8;
    }
    while (carry > 0) {
      bytes.push(carry & 0xff);
      carry >>= 8;
    }
  }
  const out = new Uint8Array(zeros + (bytes.length === 1 && bytes[0] === 0 ? 0 : bytes.length));
  if (!(bytes.length === 1 && bytes[0] === 0)) {
    for (let i = 0; i < bytes.length; i++) out[zeros + i] = bytes[bytes.length - 1 - i]!;
  }
  return out;
}

function decodeKeyOrSig(encoded: string, expectedLen: number): Uint8Array | null {
  if (/^[0-9a-fA-F]+$/.test(encoded) && encoded.length === expectedLen * 2) {
    return Uint8Array.from(Buffer.from(encoded, "hex"));
  }
  const b58 = decodeBase58(encoded);
  if (b58 && b58.length === expectedLen) return b58;
  return null;
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const isNonEmptyString = (v: unknown): v is string => typeof v === "string" && v.trim().length > 0;
const isMinor = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v >= 0;
const parseIso = (v: unknown): number | null => {
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}T/.test(v)) return null;
  const t = Date.parse(v);
  return Number.isNaN(t) ? null : t;
};

/** Manual, field-by-field validation. Returns a defensive copy on success. */
export function validateMandate(input: unknown): MandateValidation {
  const errors: string[] = [];
  if (!isObj(input)) return { ok: false, errors: ["mandate must be an object"] };
  const m = input;

  if (!isNonEmptyString(m.id)) errors.push("id must be a non-empty string");
  if (m.version !== 1) errors.push("version must be 1");

  if (m.chain !== undefined && !SUPPORTED_CHAINS.includes(m.chain as ChainId))
    errors.push(`chain must be one of ${SUPPORTED_CHAINS.join(", ")}`);

  if (!isNonEmptyString(m.principalRef)) errors.push("principalRef must be a non-empty string");
  else if (m.principalRef.includes("@") || /\s/.test(m.principalRef))
    errors.push("principalRef must be an opaque reference, not PII (no '@' or whitespace)");

  const pv = m.principalVerification;
  if (!isObj(pv)) errors.push("principalVerification must be an object");
  else {
    if (!PRINCIPAL_VERIFICATION_METHODS.includes(pv.method as PrincipalVerificationMethod))
      errors.push("principalVerification.method must be 'concordium-id-zk', 'solana-attestation', 'eudi-sd-jwt', or 'none'");
    if (typeof pv.statement !== "string") errors.push("principalVerification.statement must be a string");
    if (pv.proofHash !== null && !isNonEmptyString(pv.proofHash)) errors.push("principalVerification.proofHash must be a string or null");
    if (pv.mode !== "REAL" && pv.mode !== "SIMULATED") errors.push("principalVerification.mode must be 'REAL' or 'SIMULATED'");
  }

  if (!isNonEmptyString(m.buyerAgentId)) errors.push("buyerAgentId must be a non-empty string");
  if (!isNonEmptyString(m.asset)) errors.push("asset must be a non-empty string");
  if (!(typeof m.decimals === "number" && Number.isSafeInteger(m.decimals) && m.decimals >= 0 && m.decimals <= 18))
    errors.push("decimals must be an integer 0..18");

  if (!isMinor(m.maxPerPurchase)) errors.push("maxPerPurchase must be a non-negative safe integer (minor units)");
  if (!isMinor(m.totalBudget)) errors.push("totalBudget must be a non-negative safe integer (minor units)");
  if (!isMinor(m.humanApprovalAbove)) errors.push("humanApprovalAbove must be a non-negative safe integer (minor units)");
  if (isMinor(m.maxPerPurchase) && isMinor(m.totalBudget) && m.maxPerPurchase > m.totalBudget)
    errors.push("maxPerPurchase must not exceed totalBudget");

  if (!Array.isArray(m.allowedCategories) || m.allowedCategories.length === 0)
    errors.push("allowedCategories must be a non-empty array");
  else {
    for (const c of m.allowedCategories)
      if (!MERCHANT_CATEGORIES.includes(c as MerchantCategory)) errors.push(`allowedCategories contains unknown category ${JSON.stringify(c)}`);
    if (new Set(m.allowedCategories).size !== m.allowedCategories.length) errors.push("allowedCategories must not contain duplicates");
  }

  if (typeof m.requireVerifiedSeller !== "boolean") errors.push("requireVerifiedSeller must be a boolean");
  if (typeof m.allowQuoteIncrease !== "boolean") errors.push("allowQuoteIncrease must be a boolean");
  if (typeof m.revoked !== "boolean") errors.push("revoked must be a boolean");

  const issued = parseIso(m.issuedAt);
  const expires = parseIso(m.expiresAt);
  if (issued === null) errors.push("issuedAt must be an ISO 8601 date");
  if (expires === null) errors.push("expiresAt must be an ISO 8601 date");
  if (issued !== null && expires !== null && expires <= issued) errors.push("expiresAt must be after issuedAt");

  if (m.signature !== undefined) {
    const sig = m.signature;
    if (!isObj(sig)) errors.push("signature must be an object");
    else {
      if (sig.algorithm !== "ed25519") errors.push("signature.algorithm must be 'ed25519'");
      if (!isNonEmptyString(sig.publicKey) || !decodeKeyOrSig(sig.publicKey, 32))
        errors.push("signature.publicKey must be a 32-byte base58 or hex Ed25519 public key");
      if (!isNonEmptyString(sig.signature) || !decodeKeyOrSig(sig.signature, 64))
        errors.push("signature.signature must be a 64-byte base58 or hex Ed25519 signature");
      if (parseIso(sig.signedAt) === null) errors.push("signature.signedAt must be an ISO 8601 date");
    }
  }

  if (errors.length) return { ok: false, errors };
  const v = m as unknown as Mandate;
  const copy: Mandate = {
    ...v,
    principalVerification: { ...v.principalVerification },
    allowedCategories: [...v.allowedCategories],
  };
  if (v.signature) copy.signature = { ...v.signature };
  return { ok: true, mandate: copy };
}

/** Canonical SHA-256 hash of a mandate (excludes `signature` so signing never mutates the hash). */
export const mandateHash = (m: Mandate): string => {
  const { signature: _sig, ...unsigned } = m;
  return hashCanonical(unsigned);
};

/** Exact UTF-8 message signed by the principal wallet (e.g. Phantom/Solflare signMessage). */
export const mandateSigningMessage = (m: Mandate): string =>
  `Trusted Checkout Mandate v1\nid:${m.id}\nhash:${mandateHash(m)}`;

/** Exact UTF-8 message signed by the principal wallet to revoke a mandate. */
export const revocationSigningMessage = (mandateId: string, hash: string, revokedAt: string): string =>
  `Trusted Checkout Revoke Mandate v1\nid:${mandateId}\nhash:${hash}\nrevokedAt:${revokedAt}`;

function verifyEd25519(message: string, publicKey: string, signature: string): SignatureCheck {
  const pubBytes = decodeKeyOrSig(publicKey, 32);
  if (!pubBytes) return { ok: false, reason: "invalid Ed25519 public key encoding" };
  const sigBytes = decodeKeyOrSig(signature, 64);
  if (!sigBytes) return { ok: false, reason: "invalid Ed25519 signature encoding" };
  try {
    const keyObj = createPublicKey({ key: Buffer.concat([ED25519_SPKI_PREFIX, Buffer.from(pubBytes)]), format: "der", type: "spki" });
    const valid = cryptoVerify(null, Buffer.from(message, "utf8"), keyObj, Buffer.from(sigBytes));
    return valid ? { ok: true } : { ok: false, reason: "Ed25519 signature verification failed" };
  } catch (e) {
    return { ok: false, reason: `Ed25519 verification error: ${(e as Error).message}` };
  }
}

/** Sign a mandate using a 32-byte raw Ed25519 seed (for tests, CLI, and server-side harnesses). */
export function signMandateWithEd25519(
  m: Mandate,
  seed32: Uint8Array,
  publicKey32: Uint8Array,
  signedAt: Date,
  encoding: "base58" | "hex" = "base58"
): Mandate {
  if (seed32.length !== 32) throw new RangeError("seed32 must be 32 bytes");
  if (publicKey32.length !== 32) throw new RangeError("publicKey32 must be 32 bytes");
  const privObj = createPrivateKey({ key: Buffer.concat([ED25519_PKCS8_PREFIX, Buffer.from(seed32)]), format: "der", type: "pkcs8" });
  const msg = mandateSigningMessage(m);
  const sigBytes = cryptoSign(null, Buffer.from(msg, "utf8"), privObj);
  const enc = (b: Uint8Array) => (encoding === "base58" ? encodeBase58(b) : Buffer.from(b).toString("hex"));
  return {
    ...m,
    principalVerification: { ...m.principalVerification },
    allowedCategories: [...m.allowedCategories],
    signature: {
      algorithm: "ed25519",
      publicKey: enc(publicKey32),
      signature: enc(sigBytes),
      signedAt: signedAt.toISOString(),
    },
  };
}

/** Verify a mandate's Ed25519 signature and Solana principalRef binding. */
export function verifyMandateSignature(m: Mandate): SignatureCheck {
  if (!m.signature) return { ok: false, reason: "mandate is unsigned" };
  if (m.signature.algorithm !== "ed25519") return { ok: false, reason: `unsupported signature algorithm ${String(m.signature.algorithm)}` };
  if (m.principalRef.startsWith("solana:")) {
    const expectedPubkey = m.principalRef.slice("solana:".length);
    const expectedBytes = decodeKeyOrSig(expectedPubkey, 32);
    const sigPubBytes = decodeKeyOrSig(m.signature.publicKey, 32);
    if (!expectedBytes || !sigPubBytes || Buffer.compare(Buffer.from(expectedBytes), Buffer.from(sigPubBytes)) !== 0) {
      return { ok: false, reason: "signature publicKey does not match solana principalRef" };
    }
  }
  return verifyEd25519(mandateSigningMessage(m), m.signature.publicKey, m.signature.signature);
}

/** Create a signed revocation record using a 32-byte raw Ed25519 seed. */
export function signMandateRevocation(
  m: Mandate,
  seed32: Uint8Array,
  publicKey32: Uint8Array,
  revokedAt: Date,
  encoding: "base58" | "hex" = "base58"
): SignedRevocation {
  if (seed32.length !== 32) throw new RangeError("seed32 must be 32 bytes");
  if (publicKey32.length !== 32) throw new RangeError("publicKey32 must be 32 bytes");
  const hash = mandateHash(m);
  const iso = revokedAt.toISOString();
  const privObj = createPrivateKey({ key: Buffer.concat([ED25519_PKCS8_PREFIX, Buffer.from(seed32)]), format: "der", type: "pkcs8" });
  const sigBytes = cryptoSign(null, Buffer.from(revocationSigningMessage(m.id, hash, iso), "utf8"), privObj);
  const enc = (b: Uint8Array) => (encoding === "base58" ? encodeBase58(b) : Buffer.from(b).toString("hex"));
  return {
    mandateId: m.id,
    mandateHash: hash,
    revokedAt: iso,
    signature: {
      algorithm: "ed25519",
      publicKey: enc(publicKey32),
      signature: enc(sigBytes),
      signedAt: iso,
    },
  };
}

/** Verify a signed revocation against the target mandate. */
export function verifyMandateRevocation(m: Mandate, rev: SignedRevocation): SignatureCheck {
  if (rev.mandateId !== m.id) return { ok: false, reason: "revocation mandateId mismatch" };
  if (rev.mandateHash !== mandateHash(m)) return { ok: false, reason: "revocation mandateHash mismatch" };
  if (m.principalRef.startsWith("solana:")) {
    const expectedPubkey = m.principalRef.slice("solana:".length);
    const expectedBytes = decodeKeyOrSig(expectedPubkey, 32);
    const sigPubBytes = decodeKeyOrSig(rev.signature.publicKey, 32);
    if (!expectedBytes || !sigPubBytes || Buffer.compare(Buffer.from(expectedBytes), Buffer.from(sigPubBytes)) !== 0) {
      return { ok: false, reason: "revocation signer does not match solana principalRef" };
    }
  }
  return verifyEd25519(
    revocationSigningMessage(rev.mandateId, rev.mandateHash, rev.revokedAt),
    rev.signature.publicKey,
    rev.signature.signature
  );
}

export function mandateStatus(m: Mandate, now: Date): MandateStatus {
  if (m.revoked) return "revoked";
  const t = now.getTime();
  if (t < Date.parse(m.issuedAt)) return "not_yet_valid";
  if (t >= Date.parse(m.expiresAt)) return "expired";
  return "active";
}

export const revokeMandate = (m: Mandate): Mandate => ({
  ...m,
  principalVerification: { ...m.principalVerification },
  allowedCategories: [...m.allowedCategories],
  revoked: true,
});

/** Remaining budget in minor units, never negative. */
export function remainingBudget(m: Mandate, spent: number): number {
  if (!Number.isSafeInteger(spent) || spent < 0) throw new RangeError("spent must be a non-negative safe integer");
  return Math.max(0, m.totalBudget - spent);
}

export const DEMO_BUYER_AGENT_ID = "ccd:testnet:cis8004:12802.0:JyP9Twictrjsu9cE8DdaH";
export const DEMO_PRINCIPAL_REF = "ccd-account:4d7218sWLK55SJjoiZy9vzcsuM6bxwUi1tbkeZ2VJCAQviMHf6";
const CCD = 1_000_000;

/** The demo mandate: CCD (6 decimals), 20 CCD per purchase, 50 CCD total, eSIM + airtime, valid 24 h. */
export function demoMandate(now: Date, overrides: Partial<Mandate> = {}): Mandate {
  const base: Mandate = {
    id: "mandate-demo-001",
    version: 1,
    principalRef: DEMO_PRINCIPAL_REF,
    principalVerification: {
      method: "concordium-id-zk",
      statement: "age>=18;nationality-not-in:BY,CU,IR,KP,RU,SY",
      proofHash: null,
      mode: "SIMULATED",
    },
    buyerAgentId: DEMO_BUYER_AGENT_ID,
    asset: "CCD",
    decimals: 6,
    maxPerPurchase: 20 * CCD,
    totalBudget: 50 * CCD,
    allowedCategories: ["esim", "airtime"],
    requireVerifiedSeller: true,
    allowQuoteIncrease: false,
    humanApprovalAbove: 15 * CCD,
    issuedAt: now.toISOString(),
    expiresAt: new Date(now.getTime() + 24 * 3600 * 1000).toISOString(),
    revoked: false,
  };
  return { ...base, ...overrides };
}
