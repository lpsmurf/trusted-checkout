import { beforeEach, describe, expect, it, vi } from "vitest";
import request from "supertest";
import type { RequestHandler } from "express";
import { loadConfig, type AgentRef } from "@trusted-checkout/shared";
import { StoreDb } from "@trusted-checkout/spend-log";
import type { BadgeChecker } from "@trusted-checkout/registry";
import type { PresentationVerifier } from "@trusted-checkout/identity";
import { createApp } from "../src/app.js";

const ACCOUNT = "3psD65ouCpQPFATLbgCbuthkV1d1TKwKVqkkb85XpJeaF35A2s";
const NOW = 1_800_000_000_000;
const EMPLOYER = "agent:concordium:employer-7";
const badges: BadgeChecker = {
  async check(badge) {
    const valid = badge === EMPLOYER;
    return { badge, valid, network: "testnet", tokenId: valid ? 7 : null, ownerAccount: null, agentUri: null, badgePresent: valid, status: valid ? "Active" : null, cardHashMatches: valid, issues: [] } as AgentRef;
  }
};
const verifier: PresentationVerifier = {
  async verify() { return { ok: false, presentationHash: "x" }; }
};
const paymentMiddleware = vi.fn((_req, _res, next) => next()) as RequestHandler;
const paywall = vi.fn((_priceFor, _onSettled) => paymentMiddleware);

let db: StoreDb;
let app: ReturnType<typeof createApp>;

function body() {
  return {
    employer: { agentRef: EMPLOYER, registered: true },
    recipients: [{
      employeeRef: "employee-opaque-1",
      payoutAccount: ACCOUNT,
      amountAtomic: "125000",
      asset: "PLT-EUR",
      identityPresentationHash: "a".repeat(64),
      statement: "identity-account-control",
      issuedAt: NOW - 1_000,
      expiresAt: NOW + 60_000
    }],
    policy: {
      expectedAsset: "PLT-EUR",
      requiredStatement: "identity-account-control",
      maxPerRecipientAtomic: "200000",
      maxBatchTotalAtomic: "500000",
      currentTimestamp: NOW,
      requireEmploymentCredential: false
    }
  };
}

beforeEach(async () => {
  paywall.mockClear();
  paymentMiddleware.mockClear();
  db = StoreDb.open(":memory:");
  await db.migrate();
  app = createApp({ cfg: loadConfig({}), db, badges, verifier, paywall });
});

describe("POST /payroll/preview", () => {
  it("returns a labeled preview without invoking payment or persisting input", async () => {
    const before = await db.dumpAll();
    const response = await request(app).post("/payroll/preview").send(body());

    expect(response.status).toBe(200);
    expect(response.body.previewOnly).toBe(true);
    expect(response.body.plan).toMatchObject({ totalAmountAtomic: "125000", asset: "PLT-EUR" });
    expect(response.body.plan.transfers).toEqual([{ employeeRef: "employee-opaque-1", to: ACCOUNT, amountAtomic: "125000", asset: "PLT-EUR" }]);
    expect(paymentMiddleware).not.toHaveBeenCalled();
    expect(await db.dumpAll()).toBe(before);
  });

  it("returns a structured 400 for an invalid grant", async () => {
    const input = body();
    input.recipients[0]!.identityPresentationHash = "raw-presentation";
    const response = await request(app).post("/payroll/preview").send(input);

    expect(response.status).toBe(400);
    expect(response.body).toEqual({
      previewOnly: true,
      error: "payroll_validation_failed",
      code: "invalid_proof_hash",
      employeeRef: "employee-opaque-1"
    });
  });

  it("does not trust a caller's employer registration assertion", async () => {
    const input = body();
    input.employer.agentRef = "unregistered-agent";
    input.employer.registered = true;
    const response = await request(app).post("/payroll/preview").send(input);

    expect(response.status).toBe(400);
    expect(response.body).toEqual({
      previewOnly: true,
      error: "payroll_validation_failed",
      code: "employer_not_registered"
    });
  });
});