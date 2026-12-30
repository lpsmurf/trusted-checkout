import { createHash, randomBytes } from "node:crypto";
import {
  Web3StatementBuilder,
  VerifiablePresentation,
  verifyPresentation,
  getPublicData,
  CredentialRegistrationId,
  CIS4,
  type CredentialStatements,
  type ConcordiumGRPCClient
} from "@concordium/web-sdk";

export interface EligibilityPolicy {
  minimumAge: number;
  sanctionedNationalities: string[]; // ISO 3166-1 alpha-2
  identityProviders: number[];
}

/** Human-readable statement string stored with a grant (no attributes). */
export function statementLabel(p: EligibilityPolicy): string {
  return `age>=${p.minimumAge};nationality-not-in:${[...p.sanctionedNationalities].sort().join(",")}`;
}

/**
 * Proof request for the owner's wallet: identity credential from an allowed IdP,
 * date of birth at least `minimumAge` years ago, nationality NOT in the sanctions set.
 * Nothing is revealed; both are zero-knowledge statements.
 */
export function buildStatement(p: EligibilityPolicy): CredentialStatements {
  return new Web3StatementBuilder()
    .addForIdentityCredentials(p.identityProviders, (b) =>
      b.addMinimumAge(p.minimumAge).addNonMembership("nationality", p.sanctionedNationalities)
    )
    .getStatements();
}

export function newChallenge(): string {
  // 32-byte hex challenge, bound to the request and checked on verify.
  return randomBytes(32).toString("hex");
}

export function presentationHash(json: string): string {
  return createHash("sha256").update(json).digest("hex");
}

export interface VerifyResult {
  ok: boolean;
  reason?: string;
  presentationHash: string;
  /** Account addresses (base58) that own the account credentials the presentation is over. */
  accounts?: string[];
}

export interface PresentationVerifier {
  verify(presentationJson: string, expectedChallenge: string, policy: EligibilityPolicy): Promise<VerifyResult>;
}

/**
 * Verifies a Concordium verifiable presentation against the chain:
 * fetches the credentials' public data and requires every credential to be Active, verifies the
 * ZK proofs with the global cryptographic parameters, then checks the challenge and
 * that the proven statements are exactly the ones we asked for.
 */
export class ConcordiumPresentationVerifier implements PresentationVerifier {
  constructor(private grpc: ConcordiumGRPCClient, private network: "Testnet" | "Mainnet" = "Testnet") {}

  async verify(presentationJson: string, expectedChallenge: string, policy: EligibilityPolicy): Promise<VerifyResult> {
    const hash = presentationHash(presentationJson);
    try {
      const presentation = VerifiablePresentation.fromString(presentationJson);
      const publicData = await getPublicData(this.grpc, this.network, presentation);
      // getPublicData reports each credential's status but does not reject expired,
      // revoked or not-yet-active credentials: a cryptographically valid proof is not enough.
      if (!publicData.length || publicData.some((d) => d.status !== CIS4.CredentialStatus.Active)) {
        return { ok: false, reason: "credential_not_active", presentationHash: hash };
      }
      const global = await this.grpc.getCryptographicParameters();
      const request = verifyPresentation(presentation, global, publicData.map((d) => d.inputs));

      if (request.challenge !== expectedChallenge) return { ok: false, reason: "challenge_mismatch", presentationHash: hash };

      const expected = buildStatement(policy)[0]?.statement ?? [];
      const proven = request.credentialStatements[0]?.statement ?? [];
      if (!statementsSatisfy(proven, expected)) {
        return { ok: false, reason: "statement_mismatch", presentationHash: hash };
      }
      const accounts: string[] = [];
      for (const s of request.credentialStatements) {
        const m = /:cred:([0-9a-fA-F]+)$/.exec(String(s.id));
        if (!m) return { ok: false, reason: "not_an_account_credential", presentationHash: hash };
        const info = await this.grpc.getAccountInfo(CredentialRegistrationId.fromHexString(m[1]!));
        accounts.push(info.accountAddress.address);
      }
      return { ok: true, presentationHash: hash, accounts };
    } catch (e) {
      return { ok: false, reason: `verification_failed: ${(e as Error).message}`, presentationHash: hash };
    }
  }
}

/**
 * True when the proven statements cover what we require: same attribute tags and types,
 * the same sanctions set, and a dob upper bound at least as strict as ours (the request
 * may have been built on an earlier day, which is stricter, never looser).
 */
export function statementsSatisfy(proven: any[], expected: any[]): boolean {
  if (proven.length !== expected.length) return false;
  const byTag = new Map(proven.map((s) => [s.attributeTag, s]));
  return expected.every((e) => {
    const p = byTag.get(e.attributeTag);
    if (!p || p.type !== e.type) return false;
    if (e.type === "AttributeInRange" && e.attributeTag === "dob") return String(p.upper) <= String(e.upper);
    if (Array.isArray(e.set)) return JSON.stringify([...p.set].sort()) === JSON.stringify([...e.set].sort());
    return JSON.stringify(p) === JSON.stringify(e);
  });
}

export * from "./solana-attestation.js";
export * from "./eudi-wallet.js";
