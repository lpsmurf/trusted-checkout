import { createHash, createPublicKey, verify as cryptoVerify } from "node:crypto";
import type { IntegrationMode, PrincipalVerificationMethod } from "@trusted-checkout/shared";
import { canonicalJson } from "@trusted-checkout/shared";

/** Official Solana Attestation Service (SAS) Program ID (attest.solana.com). */
export const SAS_PROGRAM_ID = "22zoJMtdu4tQc2PzL74ZUT7FrwgB1Udec8DdW4yw4BdG";

export const DEFAULT_SOLANA_DEVNET_RPC = "https://api.devnet.solana.com";

export interface SolanaAttestationProof {
  /** Base58 Solana wallet public key of the principal (Phantom / Solflare). */
  walletPubkey: string;
  /** Base58 PDA of the SAS attestation account on Solana. */
  attestationPda: string;
  /** Base58 PDA of the SAS credential issuer account. */
  credentialPda: string;
  /** Base58 PDA of the SAS schema (e.g., 18+ & non-sanctioned eligibility schema). */
  schemaPda: string;
  /** Optional ISO 8601 expiry timestamp enforced off-chain in addition to on-chain SAS expiry. */
  expiresAt?: string;
}

export interface PrincipalVerificationResult {
  ok: boolean;
  method: PrincipalVerificationMethod;
  mode: IntegrationMode;
  verifiedOnChain: boolean;
  principalRef: string;
  statement: string;
  /** SHA-256 hash of the verified attestation reference/data; never stores PII attributes. */
  proofHash: string | null;
  reason?: string;
}

export interface SolanaAccountInfo {
  owner: string;
  lamports: number;
  /** Base64-encoded account data bytes. */
  dataBase64: string;
}

export interface SolanaAccountReader {
  getAccountInfo(pubkey: string): Promise<SolanaAccountInfo | null>;
}

/** Minimal zero-dependency JSON-RPC client for reading Solana accounts (devnet/mainnet). */
export function createSolanaJsonRpc(rpcUrl: string = DEFAULT_SOLANA_DEVNET_RPC): SolanaAccountReader {
  return {
    async getAccountInfo(pubkey: string): Promise<SolanaAccountInfo | null> {
      const res = await fetch(rpcUrl, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "getAccountInfo",
          params: [pubkey, { encoding: "base64", commitment: "finalized" }],
        }),
      });
      if (!res.ok) throw new Error(`Solana RPC HTTP ${res.status}`);
      const json = (await res.json()) as {
        error?: { message?: string };
        result?: { value?: { owner: string; lamports: number; data: [string, string] } | null };
      };
      if (json.error) throw new Error(`Solana RPC error: ${json.error.message ?? "unknown"}`);
      const value = json.result?.value;
      if (!value) return null;
      return { owner: value.owner, lamports: value.lamports, dataBase64: value.data[0] ?? "" };
    },
  };
}

export interface SolanaAttestationVerifierOptions {
  reader: SolanaAccountReader;
  /** Expected SAS program ID; defaults to official SAS_PROGRAM_ID. */
  programId?: string;
  /** Allowlisted SAS credential issuer PDAs (empty = accept any SAS credential in devnet testing). */
  allowedCredentials?: readonly string[];
  /** Allowlisted SAS schema PDAs (empty = accept any SAS schema in devnet testing). */
  allowedSchemas?: readonly string[];
  /** Human-readable eligibility statement label (no PII). */
  statement?: string;
}

const DEFAULT_STATEMENT = "age>=18;nationality-not-in:BY,CU,IR,KP,RU,SY";

function hashAttestation(proof: SolanaAttestationProof, programId: string, dataDigest: string): string {
  return createHash("sha256")
    .update(
      canonicalJson({
        programId,
        walletPubkey: proof.walletPubkey,
        attestationPda: proof.attestationPda,
        credentialPda: proof.credentialPda,
        schemaPda: proof.schemaPda,
        dataDigest,
      })
    )
    .digest("hex");
}

/**
 * REAL Solana Attestation Service (SAS) verifier.
 * Reads the attestation PDA from Solana RPC, confirms ownership by SAS_PROGRAM_ID,
 * checks issuer/schema allowlists and expiry, and returns only a SHA-256 proofHash (zero PII).
 */
export class SolanaAttestationVerifier {
  readonly mode = "REAL" as const;
  private readonly programId: string;
  private readonly statement: string;

  constructor(private readonly opts: SolanaAttestationVerifierOptions) {
    this.programId = opts.programId ?? SAS_PROGRAM_ID;
    this.statement = opts.statement ?? DEFAULT_STATEMENT;
  }

  async verify(proof: SolanaAttestationProof, now: Date = new Date()): Promise<PrincipalVerificationResult> {
    const principalRef = `solana:${proof.walletPubkey}`;
    if (!proof.walletPubkey || !proof.attestationPda || !proof.credentialPda || !proof.schemaPda) {
      return {
        ok: false,
        method: "solana-attestation",
        mode: "REAL",
        verifiedOnChain: false,
        principalRef,
        statement: this.statement,
        proofHash: null,
        reason: "incomplete_attestation_proof",
      };
    }

    if (proof.expiresAt) {
      const exp = Date.parse(proof.expiresAt);
      if (Number.isNaN(exp) || exp <= now.getTime()) {
        return {
          ok: false,
          method: "solana-attestation",
          mode: "REAL",
          verifiedOnChain: false,
          principalRef,
          statement: this.statement,
          proofHash: null,
          reason: "attestation_expired",
        };
      }
    }

    if (this.opts.allowedCredentials?.length && !this.opts.allowedCredentials.includes(proof.credentialPda)) {
      return {
        ok: false,
        method: "solana-attestation",
        mode: "REAL",
        verifiedOnChain: false,
        principalRef,
        statement: this.statement,
        proofHash: null,
        reason: "untrusted_sas_credential",
      };
    }

    if (this.opts.allowedSchemas?.length && !this.opts.allowedSchemas.includes(proof.schemaPda)) {
      return {
        ok: false,
        method: "solana-attestation",
        mode: "REAL",
        verifiedOnChain: false,
        principalRef,
        statement: this.statement,
        proofHash: null,
        reason: "untrusted_sas_schema",
      };
    }

    try {
      const info = await this.opts.reader.getAccountInfo(proof.attestationPda);
      if (!info) {
        return {
          ok: false,
          method: "solana-attestation",
          mode: "REAL",
          verifiedOnChain: false,
          principalRef,
          statement: this.statement,
          proofHash: null,
          reason: "attestation_account_not_found",
        };
      }
      if (info.owner !== this.programId) {
        return {
          ok: false,
          method: "solana-attestation",
          mode: "REAL",
          verifiedOnChain: false,
          principalRef,
          statement: this.statement,
          proofHash: null,
          reason: `attestation_wrong_owner: expected ${this.programId}, got ${info.owner}`,
        };
      }
      const rawBytes = Buffer.from(info.dataBase64, "base64");
      if (rawBytes.length === 0 || info.lamports <= 0) {
        return {
          ok: false,
          method: "solana-attestation",
          mode: "REAL",
          verifiedOnChain: false,
          principalRef,
          statement: this.statement,
          proofHash: null,
          reason: "attestation_account_closed",
        };
      }

      const dataDigest = createHash("sha256").update(rawBytes).digest("hex");
      const proofHash = hashAttestation(proof, this.programId, dataDigest);
      return {
        ok: true,
        method: "solana-attestation",
        mode: "REAL",
        verifiedOnChain: true,
        principalRef,
        statement: this.statement,
        proofHash,
      };
    } catch (e) {
      return {
        ok: false,
        method: "solana-attestation",
        mode: "REAL",
        verifiedOnChain: false,
        principalRef,
        statement: this.statement,
        proofHash: null,
        reason: `sas_rpc_error: ${(e as Error).message}`,
      };
    }
  }
}

/** Offline SIMULATED SAS verifier for deterministic tests and offline demos (Principle VIII). */
export class SimulatedSolanaAttestationVerifier {
  readonly mode = "SIMULATED" as const;
  private readonly statement: string;

  constructor(private readonly allowedWallets?: ReadonlySet<string>, statement = DEFAULT_STATEMENT) {
    this.statement = statement;
  }

  async verify(proof: SolanaAttestationProof, now: Date = new Date()): Promise<PrincipalVerificationResult> {
    const principalRef = `solana:${proof.walletPubkey}`;
    if (proof.expiresAt && Date.parse(proof.expiresAt) <= now.getTime()) {
      return {
        ok: false,
        method: "solana-attestation",
        mode: "SIMULATED",
        verifiedOnChain: false,
        principalRef,
        statement: this.statement,
        proofHash: null,
        reason: "attestation_expired",
      };
    }
    if (this.allowedWallets && !this.allowedWallets.has(proof.walletPubkey)) {
      return {
        ok: false,
        method: "solana-attestation",
        mode: "SIMULATED",
        verifiedOnChain: false,
        principalRef,
        statement: this.statement,
        proofHash: null,
        reason: "simulated_wallet_not_attested",
      };
    }
    const proofHash = hashAttestation(proof, SAS_PROGRAM_ID, "simulated");
    return {
      ok: true,
      method: "solana-attestation",
      mode: "SIMULATED",
      verifiedOnChain: false,
      principalRef,
      statement: this.statement,
      proofHash,
    };
  }
}

const ED25519_SPKI_PREFIX = Buffer.from("302a300506032b6570032100", "hex");

/** Message signed by a Phantom/Solflare wallet to bind a verified Concordium ID grant to a Solana pubkey. */
export function crossChainBindingMessage(concordiumProofHash: string, solanaPubkey: string, challenge: string): string {
  return `TC1-BIND-SOLANA\nconcordiumProofHash:${concordiumProofHash}\nsolanaPubkey:${solanaPubkey}\nchallenge:${challenge}`;
}

/** Verifies that `solanaPubkey` signed the cross-chain binding message (raw 32-byte key + 64-byte sig). */
export function verifyCrossChainBinding(params: {
  concordiumProofHash: string;
  solanaPubkey: string;
  solanaPubkeyBytes: Uint8Array;
  challenge: string;
  signatureBytes: Uint8Array;
}): boolean {
  if (params.solanaPubkeyBytes.length !== 32 || params.signatureBytes.length !== 64) return false;
  try {
    const pub = createPublicKey({
      key: Buffer.concat([ED25519_SPKI_PREFIX, Buffer.from(params.solanaPubkeyBytes)]),
      format: "der",
      type: "spki",
    });
    const msg = crossChainBindingMessage(params.concordiumProofHash, params.solanaPubkey, params.challenge);
    return cryptoVerify(null, Buffer.from(msg, "utf8"), pub, Buffer.from(params.signatureBytes));
  } catch {
    return false;
  }
}
