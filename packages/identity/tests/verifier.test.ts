import { describe, it, expect, vi, beforeEach } from "vitest";

const sdk = vi.hoisted(() => ({ getPublicData: vi.fn(), verifyPresentation: vi.fn() }));
vi.mock("@concordium/web-sdk", async (orig) => {
  const real: any = await orig();
  return {
    ...real,
    VerifiablePresentation: { fromString: vi.fn(() => ({})) },
    getPublicData: sdk.getPublicData,
    verifyPresentation: sdk.verifyPresentation
  };
});

import { CIS4 } from "@concordium/web-sdk";
import { ConcordiumPresentationVerifier, buildStatement } from "../src/index.js";

const policy = { minimumAge: 18, sanctionedNationalities: ["KP"], identityProviders: [0] };
const CRED = "a".repeat(96);
const grpc: any = {
  getCryptographicParameters: vi.fn(async () => ({})),
  getAccountInfo: vi.fn(async () => ({ accountAddress: { address: "OWNER" } }))
};

function proofFor(challenge: string) {
  const statement = buildStatement(policy)[0]!.statement;
  return { challenge, credentialStatements: [{ id: `did:ccd:testnet:cred:${CRED}`, statement }] };
}

describe("ConcordiumPresentationVerifier credential status", () => {
  beforeEach(() => { vi.clearAllMocks(); sdk.verifyPresentation.mockImplementation(() => proofFor("c1")); });

  it("accepts a proof from an active credential", async () => {
    sdk.getPublicData.mockResolvedValue([{ status: CIS4.CredentialStatus.Active, inputs: {} }]);
    const r = await new ConcordiumPresentationVerifier(grpc).verify("{}", "c1", policy);
    expect(r).toMatchObject({ ok: true, accounts: ["OWNER"] });
  });

  for (const status of [CIS4.CredentialStatus.Expired, CIS4.CredentialStatus.Revoked, CIS4.CredentialStatus.NotActivated]) {
    it(`rejects a valid proof from a ${CIS4.CredentialStatus[status]} credential`, async () => {
      sdk.getPublicData.mockResolvedValue([{ status: CIS4.CredentialStatus.Active, inputs: {} }, { status, inputs: {} }]);
      const r = await new ConcordiumPresentationVerifier(grpc).verify("{}", "c1", policy);
      expect(r).toMatchObject({ ok: false, reason: "credential_not_active" });
      expect(sdk.verifyPresentation).not.toHaveBeenCalled();
    });
  }
});
