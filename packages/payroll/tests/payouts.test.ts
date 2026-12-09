import { describe, it, expect } from "vitest";
import { AuditChain, verifyChain, tamperCopy } from "@trusted-checkout/audit-passport";
import {
  planPayouts, executePayouts, buildPayoutPassport, validatePayoutMandate, SimulatedRecipientVerifier, SimulatedPayoutAdapter,
  PresentationRecipientVerifier, type PayoutMandate, type PayoutRecipient, type PayoutAdapter
} from "../src/index.js";

const NOW = new Date("2026-12-09T12:00:00.000Z");
const STMT = "age>=18;nationality-not-in:BY,CU,IR,KP,RU,SY";
const A = "4ZpUhSzjEft4zwLU9hTrH2vnJsMvDHGHV2etvv9o951kzcXh8y";
const B = "37rqyzsRiXyfyeUGzSEo4S7aZ3ekTkddY14HnquqZdD6PydnHE";
const mandate: PayoutMandate = {
  id: "pm-1", version: 1, principalRef: "ccd-account:x", employerAgentId: "agent-1", asset: "CCD", decimals: 6,
  maxPerRecipient: 5_000_000, batchCap: 10_000_000, humanApprovalAbove: 10_000_000, requiredStatement: STMT,
  requireEmploymentCredential: false, issuedAt: "2026-12-09T00:00:00.000Z", expiresAt: "2026-12-31T00:00:00.000Z", revoked: false
};
const rec = (ref: string, amount: number, o: Partial<{ verified: boolean; statement: string; expiresAt: string; to: string; cred: string }> = {}): PayoutRecipient => ({
  employeeRef: ref, payoutAccount: o.to ?? A, amount, employmentCredentialRef: o.cred,
  proof: { fixture: { verified: o.verified ?? true, statement: o.statement ?? STMT, expiresAt: o.expiresAt ?? "2026-12-10T00:00:00.000Z" } }
});
const plan = (recipients: PayoutRecipient[], m: Partial<PayoutMandate> = {}, extra: Partial<Parameters<typeof planPayouts>[0]> = {}) => {
  const audit = new AuditChain({ clock: () => NOW });
  return planPayouts({ mandate: { ...mandate, ...m }, employerVerified: true, recipients, verifier: new SimulatedRecipientVerifier(), now: NOW, audit, batchKey: "t1", ...extra }).then((p) => ({ ...p, audit }));
};
const code = (p: Awaited<ReturnType<typeof plan>>, ref: string) => p.decisions.find((d) => d.employeeRef === ref)!.code;

describe("payout mandate", () => {
  it("validates and rejects bad mandates", () => {
    expect(validatePayoutMandate(mandate).ok).toBe(true);
    expect(validatePayoutMandate({ ...mandate, maxPerRecipient: 1.5 }).ok).toBe(false);
    expect(validatePayoutMandate({ ...mandate, principalRef: "a@b.c" }).ok).toBe(false);
    expect(validatePayoutMandate({ ...mandate, maxPerRecipient: 20_000_000 }).ok).toBe(false);
  });
});

describe("planPayouts: blocks individual recipients, pays the rest", () => {
  it("assigns a code per recipient", async () => {
    const p = await plan([
      rec("e1", 2_000_000), rec("e2", 3_000_000, { to: B }), rec("e3", 2_000_000, { expiresAt: "2026-12-09T10:00:00.000Z" }),
      rec("e4", 1_000_000, { verified: false }), rec("e5", 8_000_000), rec("e6", 1_000_000, { to: "nope" }), rec("e7", 1_000_000, { statement: "age>=18" })
    ]);
    expect(code(p, "e1")).toBe("ALLOWED");
    expect(code(p, "e2")).toBe("ALLOWED");
    expect(code(p, "e3")).toBe("GRANT_EXPIRED");
    expect(code(p, "e4")).toBe("RECIPIENT_NOT_VERIFIED");
    expect(code(p, "e5")).toBe("OVER_RECIPIENT_CAP");
    expect(code(p, "e6")).toBe("INVALID_PAYOUT_ACCOUNT");
    expect(code(p, "e7")).toBe("STATEMENT_MISMATCH");
  });
  it("applies the batch cap cumulatively in employeeRef order", async () => {
    const p = await plan([rec("c", 5_000_000), rec("a", 5_000_000), rec("b", 1_000_000)]);
    expect([code(p, "a"), code(p, "b"), code(p, "c")]).toEqual(["ALLOWED", "ALLOWED", "OVER_BATCH_CAP"]);
  });
  it("blocks everyone on an expired, revoked mandate or unverified employer", async () => {
    expect(code(await plan([rec("a", 1)], { revoked: true }), "a")).toBe("MANDATE_REVOKED");
    expect(code(await plan([rec("a", 1)], { expiresAt: "2026-12-09T11:00:00.000Z" }), "a")).toBe("MANDATE_EXPIRED");
    expect(code(await plan([rec("a", 1)], {}, { employerVerified: false }), "a")).toBe("EMPLOYER_NOT_VERIFIED");
  });
  it("requires an employment credential when the mandate says so", async () => {
    const p = await plan([rec("a", 1_000_000), rec("b", 1_000_000, { cred: "cred:issuer:123" })], { requireEmploymentCredential: true });
    expect([code(p, "a"), code(p, "b")]).toEqual(["EMPLOYMENT_CREDENTIAL_REQUIRED", "ALLOWED"]);
  });
  it("rejects duplicate recipients", async () => {
    const p = await plan([rec("a", 1_000_000), rec("a", 1_000_000)]);
    expect(p.decisions.map((d) => d.code)).toEqual(["ALLOWED", "DUPLICATE_RECIPIENT"]);
  });
  it("holds the batch above the human-approval threshold unless approved", async () => {
    expect((await plan([rec("a", 3_000_000), rec("b", 3_000_000)], { humanApprovalAbove: 5_000_000 })).held).toBe(true);
    expect((await plan([rec("a", 3_000_000), rec("b", 3_000_000)], { humanApprovalAbove: 5_000_000 }, { humanApproved: true })).held).toBe(false);
  });
  it("plan hash is deterministic and independent of input order", async () => {
    const x = await plan([rec("a", 1_000_000), rec("b", 2_000_000, { to: B })]);
    const y = await plan([rec("b", 2_000_000, { to: B }), rec("a", 1_000_000)]);
    expect(x.planHash).toBe(y.planHash);
  });
  it("audits every decision without identity data", async () => {
    const p = await plan([rec("a", 1_000_000), rec("b", 1_000_000, { verified: false })]);
    const types = p.audit.events().map((e) => e.type);
    expect(types.filter((t) => t === "payout.allowed" || t === "payout.blocked")).toHaveLength(2);
    expect(JSON.stringify(p.audit.events())).not.toMatch(/dob|nationality"|fullName/);
  });
});

describe("executePayouts and passport", () => {
  it("pays only allowed recipients, skips duplicates, never retries a thrown transfer", async () => {
    const p = await plan([rec("a", 1_000_000), rec("b", 1_000_000, { verified: false }), rec("c", 1_000_000)]);
    let calls = 0;
    const flaky: PayoutAdapter = { mode: "SIMULATED", async transfer(t) { calls++; if (t.employeeRef === "c") throw new Error("timeout"); return new SimulatedPayoutAdapter().transfer(t); } };
    const res = await executePayouts({ batchId: p.batchId, decisions: p.decisions, adapter: flaky, audit: p.audit, alreadyPaid: new Set() });
    expect(calls).toBe(2);
    expect(res.find((r) => r.employeeRef === "c")!.error).toMatch(/UNCERTAIN/);
    const again = await executePayouts({ batchId: p.batchId, decisions: p.decisions, adapter: flaky, audit: p.audit, alreadyPaid: new Set([`${p.batchId}:a`, `${p.batchId}:c`]) });
    expect(again).toHaveLength(0);
    const passport = buildPayoutPassport({ batchId: p.batchId, planHash: p.planHash, mandate, employerVerification: { verified: true, mode: "SIMULATED", source: "t" }, decisions: p.decisions, transfers: res, events: p.audit.events(), anchor: null, generatedAt: NOW.toISOString() });
    expect(passport.totals).toMatchObject({ requested: 3_000_000, approved: 2_000_000, paid: 1_000_000, blocked: 1 });
    expect(passport.eventChainHead).toBe((verifyChain(p.audit.events()) as any).head);
    const forged = tamperCopy(p.audit.events(), 0, (e) => { (e.payload as any).amount = 99; });
    expect(() => buildPayoutPassport({ batchId: p.batchId, planHash: p.planHash, mandate, employerVerification: { verified: true, mode: "SIMULATED", source: "t" }, decisions: p.decisions, transfers: res, events: forged, anchor: null, generatedAt: NOW.toISOString() })).toThrow();
  });
  it("REAL presentation verifier passes the proof through the identity verifier", async () => {
    const v = new PresentationRecipientVerifier({ async verify(json, ch) { return { ok: json === "vp" && ch === "c1", presentationHash: "h" }; } }, STMT);
    const ok = await v.verify({ ...rec("a", 1), proof: { presentation: "vp", challenge: "c1" } }, NOW);
    const bad = await v.verify({ ...rec("a", 1), proof: { presentation: "forged", challenge: "c1" } }, NOW);
    expect([ok.verified, ok.mode, ok.statement]).toEqual([true, "REAL", STMT]);
    expect(bad.verified).toBe(false);
  });
});
