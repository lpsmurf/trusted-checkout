import { generateKeyPairSync, sign as cryptoSign } from "node:crypto";
import { describe, it, expect } from "vitest";
import {
  SAS_PROGRAM_ID,
  SimulatedSolanaAttestationVerifier,
  SolanaAttestationVerifier,
  crossChainBindingMessage,
  verifyCrossChainBinding,
  type SolanaAccountReader,
  type SolanaAttestationProof,
} from "../src/index.js";

const NOW = new Date("2026-12-21T12:00:00.000Z");

const proof: SolanaAttestationProof = {
  walletPubkey: "Phant0mOwner1111111111111111111111111111111",
  attestationPda: "Attest1111111111111111111111111111111111111",
  credentialPda: "Cred111111111111111111111111111111111111111",
  schemaPda: "Schema1111111111111111111111111111111111111",
  expiresAt: "2026-12-22T12:00:00.000Z",
};

describe("SolanaAttestationVerifier (SAS)", () => {
  it("verifies an active SAS-owned attestation account and returns only a proofHash", async () => {
    const reader: SolanaAccountReader = {
      async getAccountInfo() {
        return {
          owner: SAS_PROGRAM_ID,
          lamports: 1_500_000,
          dataBase64: Buffer.from("sas-attestation-bytes").toString("base64"),
        };
      },
    };
    const verifier = new SolanaAttestationVerifier({
      reader,
      allowedCredentials: [proof.credentialPda],
      allowedSchemas: [proof.schemaPda],
    });
    const res = await verifier.verify(proof, NOW);
    expect(res.ok).toBe(true);
    expect(res.mode).toBe("REAL");
    expect(res.verifiedOnChain).toBe(true);
    expect(res.principalRef).toBe(`solana:${proof.walletPubkey}`);
    expect(res.proofHash).toMatch(/^[0-9a-f]{64}$/);
  });

  it("rejects accounts not owned by SAS_PROGRAM_ID, untrusted schemas, expired proofs, and RPC errors", async () => {
    const wrongOwner: SolanaAccountReader = {
      async getAccountInfo() {
        return { owner: "11111111111111111111111111111111", lamports: 1000, dataBase64: "AAAA" };
      },
    };
    expect((await new SolanaAttestationVerifier({ reader: wrongOwner }).verify(proof, NOW)).reason).toContain(
      "attestation_wrong_owner"
    );

    const untrusted = new SolanaAttestationVerifier({ reader: wrongOwner, allowedSchemas: ["OtherSchema"] });
    expect((await untrusted.verify(proof, NOW)).reason).toBe("untrusted_sas_schema");

    const expired = await new SolanaAttestationVerifier({ reader: wrongOwner }).verify(
      { ...proof, expiresAt: "2026-12-20T00:00:00.000Z" },
      NOW
    );
    expect(expired.reason).toBe("attestation_expired");

    const failingRpc: SolanaAccountReader = {
      async getAccountInfo() {
        throw new Error("429 Too Many Requests");
      },
    };
    const rpcErr = await new SolanaAttestationVerifier({ reader: failingRpc }).verify(proof, NOW);
    expect(rpcErr.ok).toBe(false);
    expect(rpcErr.reason).toContain("sas_rpc_error");
  });

  it("supports offline SIMULATED mode honestly", async () => {
    const sim = new SimulatedSolanaAttestationVerifier(new Set([proof.walletPubkey]));
    const ok = await sim.verify(proof, NOW);
    expect(ok.ok).toBe(true);
    expect(ok.mode).toBe("SIMULATED");
    expect(ok.verifiedOnChain).toBe(false);

    const no = await sim.verify({ ...proof, walletPubkey: "OtherWallet" }, NOW);
    expect(no.ok).toBe(false);
  });

  it("verifies cross-chain Concordium ID -> Solana pubkey binding signatures", () => {
    const { publicKey, privateKey } = generateKeyPairSync("ed25519");
    const pubDer = publicKey.export({ format: "der", type: "spki" });
    const pubBytes = Uint8Array.from(pubDer.subarray(pubDer.length - 32));
    const concordiumProofHash = "d".repeat(64);
    const challenge = "nonce-123";
    const msg = crossChainBindingMessage(concordiumProofHash, proof.walletPubkey, challenge);
    const sigBytes = Uint8Array.from(cryptoSign(null, Buffer.from(msg, "utf8"), privateKey));

    expect(
      verifyCrossChainBinding({
        concordiumProofHash,
        solanaPubkey: proof.walletPubkey,
        solanaPubkeyBytes: pubBytes,
        challenge,
        signatureBytes: sigBytes,
      })
    ).toBe(true);

    expect(
      verifyCrossChainBinding({
        concordiumProofHash,
        solanaPubkey: proof.walletPubkey,
        solanaPubkeyBytes: pubBytes,
        challenge: "wrong-challenge",
        signatureBytes: sigBytes,
      })
    ).toBe(false);
  });
});
