import { generateKeyPairSync } from "node:crypto";
import { describe, it, expect } from "vitest";
import {
  validateMandate,
  mandateHash,
  mandateStatus,
  revokeMandate,
  demoMandate,
  remainingBudget,
  encodeBase58,
  decodeBase58,
  signMandateWithEd25519,
  verifyMandateSignature,
  signMandateRevocation,
  verifyMandateRevocation,
} from "../src/index.js";

const NOW = new Date("2026-12-09T12:00:00.000Z");
const valid = () => demoMandate(NOW);

describe("validateMandate", () => {
  it("accepts the demo mandate", () => {
    const r = validateMandate(valid());
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.mandate).toEqual(valid());
  });

  it("rejects non-objects", () => {
    expect(validateMandate(null).ok).toBe(false);
    expect(validateMandate([]).ok).toBe(false);
  });

  const bad: [string, Record<string, unknown>][] = [
    ["id", { id: "" }],
    ["version", { version: 2 }],
    ["principalRef email", { principalRef: "alice@example.com" }],
    ["principalRef whitespace", { principalRef: "Alice Smith" }],
    ["principalVerification", { principalVerification: { method: "passport", statement: "", proofHash: null, mode: "REAL" } }],
    ["principalVerification mode", { principalVerification: { method: "none", statement: "", proofHash: null, mode: "FAKE" } }],
    ["buyerAgentId", { buyerAgentId: 1 }],
    ["asset", { asset: "" }],
    ["decimals", { decimals: 1.5 }],
    ["maxPerPurchase float", { maxPerPurchase: 1.5 }],
    ["maxPerPurchase negative", { maxPerPurchase: -1 }],
    ["totalBudget unsafe", { totalBudget: Number.MAX_SAFE_INTEGER + 2 }],
    ["humanApprovalAbove string", { humanApprovalAbove: "15" }],
    ["maxPerPurchase > totalBudget", { maxPerPurchase: 60_000_000 }],
    ["allowedCategories empty", { allowedCategories: [] }],
    ["allowedCategories unknown", { allowedCategories: ["esim", "weapons"] }],
    ["requireVerifiedSeller", { requireVerifiedSeller: "yes" }],
    ["allowQuoteIncrease", { allowQuoteIncrease: 0 }],
    ["revoked", { revoked: undefined }],
    ["issuedAt", { issuedAt: "yesterday" }],
    ["expiresAt", { expiresAt: "2026-13-45T00:00:00Z" }],
    ["expiresAt <= issuedAt", { expiresAt: NOW.toISOString() }],
  ];
  for (const [name, patch] of bad) {
    it(`rejects invalid ${name}`, () => {
      const r = validateMandate({ ...valid(), ...patch });
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.errors.length).toBeGreaterThan(0);
    });
  }
});

describe("status, revocation, budget", () => {
  it("is active inside the window, expired after, not yet valid before", () => {
    const m = valid();
    expect(mandateStatus(m, NOW)).toBe("active");
    expect(mandateStatus(m, new Date("2026-12-10T12:00:00.000Z"))).toBe("expired");
    expect(mandateStatus(m, new Date("2026-12-09T11:59:59.000Z"))).toBe("not_yet_valid");
  });

  it("revokeMandate returns a revoked copy without mutating the original", () => {
    const m = valid();
    const r = revokeMandate(m);
    expect(r.revoked).toBe(true);
    expect(m.revoked).toBe(false);
    expect(mandateStatus(r, NOW)).toBe("revoked");
  });

  it("remainingBudget", () => {
    expect(remainingBudget(valid(), 8_000_000)).toBe(42_000_000);
    expect(remainingBudget(valid(), 60_000_000)).toBe(0);
    expect(() => remainingBudget(valid(), 1.5)).toThrow();
  });
});

describe("mandateHash", () => {
  it("is deterministic regardless of key order", () => {
    const m = valid();
    const reordered = Object.fromEntries(Object.entries(m).reverse()) as typeof m;
    expect(mandateHash(m)).toBe(mandateHash(reordered));
    expect(mandateHash(m)).toMatch(/^[0-9a-f]{64}$/);
  });
  it("changes when any field changes", () => {
    const m = valid();
    expect(mandateHash({ ...m, totalBudget: m.totalBudget + 1 })).not.toBe(mandateHash(m));
    expect(mandateHash(revokeMandate(m))).not.toBe(mandateHash(m));
  });
});

function randomEd25519() {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const pubDer = publicKey.export({ format: "der", type: "spki" });
  const privDer = privateKey.export({ format: "der", type: "pkcs8" });
  return {
    publicKey32: Uint8Array.from(pubDer.subarray(pubDer.length - 32)),
    seed32: Uint8Array.from(privDer.subarray(privDer.length - 32)),
  };
}

describe("Ed25519 signed mandates (Phantom/Solflare)", () => {
  it("round-trips base58 keys and leading zeros", () => {
    const bytes = Uint8Array.from([0, 0, 1, 2, 3, 255, 128, 42]);
    const enc = encodeBase58(bytes);
    expect(enc.startsWith("11")).toBe(true);
    expect(decodeBase58(enc)).toEqual(bytes);
    expect(decodeBase58("0OIl")).toBeNull();
  });

  it("validates, hashes identically before/after signing, and verifies Solana Ed25519 mandates", () => {
    const { seed32, publicKey32 } = randomEd25519();
    const pubBase58 = encodeBase58(publicKey32);
    const unsigned = demoMandate(NOW, {
      chain: "solana",
      asset: "USDC",
      decimals: 6,
      principalRef: `solana:${pubBase58}`,
      principalVerification: {
        method: "solana-attestation",
        statement: "age>=18;nationality-not-in:BY,CU,IR,KP,RU,SY",
        proofHash: "a".repeat(64),
        mode: "SIMULATED",
      },
    });
    const signed = signMandateWithEd25519(unsigned, seed32, publicKey32, NOW, "base58");
    expect(mandateHash(signed)).toBe(mandateHash(unsigned));
    expect(validateMandate(signed).ok).toBe(true);
    expect(verifyMandateSignature(signed)).toEqual({ ok: true });
  });

  it("rejects tampered signed mandates and mismatched solana principalRef", () => {
    const { seed32, publicKey32 } = randomEd25519();
    const other = randomEd25519();
    const signed = signMandateWithEd25519(
      demoMandate(NOW, { chain: "solana", principalRef: `solana:${encodeBase58(publicKey32)}` }),
      seed32,
      publicKey32,
      NOW
    );
    expect(verifyMandateSignature({ ...signed, maxPerPurchase: signed.maxPerPurchase + 1 }).ok).toBe(false);
    const wrongPrincipal = signMandateWithEd25519(
      demoMandate(NOW, { chain: "solana", principalRef: `solana:${encodeBase58(other.publicKey32)}` }),
      seed32,
      publicKey32,
      NOW
    );
    expect(verifyMandateSignature(wrongPrincipal)).toEqual({
      ok: false,
      reason: "signature publicKey does not match solana principalRef",
    });
  });

  it("verifies signed revocations and rejects wrong signers", () => {
    const { seed32, publicKey32 } = randomEd25519();
    const attacker = randomEd25519();
    const m = demoMandate(NOW, { chain: "solana", principalRef: `solana:${encodeBase58(publicKey32)}` });
    const rev = signMandateRevocation(m, seed32, publicKey32, NOW);
    expect(verifyMandateRevocation(m, rev)).toEqual({ ok: true });

    const forged = signMandateRevocation(m, attacker.seed32, attacker.publicKey32, NOW);
    expect(verifyMandateRevocation(m, forged).ok).toBe(false);
  });

  it("rejects invalid chain or signature shape in validateMandate", () => {
    expect(validateMandate({ ...valid(), chain: "ethereum" }).ok).toBe(false);
    expect(
      validateMandate({
        ...valid(),
        signature: { algorithm: "ed25519", publicKey: "bad", signature: "bad", signedAt: NOW.toISOString() },
      }).ok
    ).toBe(false);
  });
});
