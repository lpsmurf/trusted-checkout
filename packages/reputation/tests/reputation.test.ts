import { describe, expect, it } from "vitest";
import type { AuditEvent, ReputationOutcome } from "@trusted-checkout/shared";
import { computeAllReputations, computeReputation, outcomesFromEvents } from "../src/index.js";

let n = 0;
const ev = (purchaseId: string, type: string, payload: Record<string, unknown>): AuditEvent =>
  ({ eventId: `e${++n}`, purchaseId, type, timestamp: "2026-12-09T10:00:00.000Z", payload, prevHash: "0".repeat(64), hash: "1".repeat(64) });

describe("computeReputation", () => {
  it("no history → 50", () => {
    const r = computeReputation("s", [{ sellerAgentId: "other", kind: "delivered", amount: 100 }]);
    expect(r).toMatchObject({ score: 50, successfulDeliveries: 0, paidVolume: 0, explanation: "No verified history yet." });
  });

  it("scores and explains", () => {
    const outs: ReputationOutcome[] = [
      { sellerAgentId: "s", kind: "delivered", amount: 1299 },
      { sellerAgentId: "s", kind: "quote_drift" }
    ];
    const r = computeReputation("s", outs);
    expect(r.score).toBe(45);
    expect(r.paidVolume).toBe(1299);
    expect(r.explanation).toBe("1 successful delivery (+10), 1 quote drift (−15). Self-reported reviews are not accepted.");
  });

  it("is deterministic and order independent", () => {
    const outs: ReputationOutcome[] = [
      { sellerAgentId: "s", kind: "delivered", amount: 5 }, { sellerAgentId: "s", kind: "refund" },
      { sellerAgentId: "s", kind: "blocked" }, { sellerAgentId: "s", kind: "dispute" }
    ];
    expect(computeReputation("s", outs)).toEqual(computeReputation("s", [...outs].reverse()));
    expect(computeReputation("s", outs).score).toBe(50 + 10 - 10 - 5 - 20);
  });

  it("clamps to 0..100", () => {
    const many = (kind: ReputationOutcome["kind"], k: number) => Array.from({ length: k }, () => ({ sellerAgentId: "s", kind, amount: 10 }));
    const hi = computeReputation("s", many("delivered", 20));
    expect(hi.score).toBe(100);
    expect(hi.paidVolume).toBe(200);
    expect(computeReputation("s", many("dispute", 10)).score).toBe(0);
    expect(Number.isInteger(hi.score)).toBe(true);
  });

  it("paidVolume only counts delivered", () => {
    expect(computeReputation("s", [{ sellerAgentId: "s", kind: "refund", amount: 999 }]).paidVolume).toBe(0);
  });

  it("computeAllReputations", () => {
    const r = computeAllReputations([{ sellerAgentId: "b", kind: "blocked" }, { sellerAgentId: "a", kind: "delivered" }]);
    expect(r.map((x) => [x.sellerAgentId, x.score])).toEqual([["a", 60], ["b", 45]]);
  });
});

describe("outcomesFromEvents", () => {
  const events: AuditEvent[] = [
    ev("p1", "router.rejected", { sellerAgentId: "drifty", code: "QUOTE_INCREASED" }),
    ev("p1", "router.rejected", { sellerAgentId: "shady", code: "SELLER_NOT_VERIFIED" }),
    ev("p1", "router.selected", { sellerAgentId: "good" }),
    ev("p1", "state.completed", { from: "delivered", to: "completed", sellerAgentId: "good", amount: 1299 }),
    ev("p2", "router.selected", { sellerAgentId: "flaky" }),
    ev("p2", "state.delivery_failed", { from: "paid", to: "delivery_failed" }),
    ev("p2", "state.refunded", { from: "refund_pending", to: "refunded", sellerAgentId: "flaky" }),
    ev("p2", "dispute.opened", { sellerAgentId: "flaky" }),
    ev("p3", "review.submitted", { sellerAgentId: "shady", stars: 5 }),
    ev("p3", "review.positive", { sellerAgentId: "shady", kind: "delivered" }),
    ev("p3", "state.completed", { amount: 100 }) // no seller → skipped
  ];

  it("derives counts from a sample event list", () => {
    const outs = outcomesFromEvents(events);
    expect(outs).toEqual([
      { sellerAgentId: "drifty", kind: "quote_drift" },
      { sellerAgentId: "shady", kind: "blocked" },
      { sellerAgentId: "good", kind: "delivered", amount: 1299 },
      { sellerAgentId: "flaky", kind: "delivery_failed" },
      { sellerAgentId: "flaky", kind: "refund" },
      { sellerAgentId: "flaky", kind: "dispute" }
    ]);
    expect(computeReputation("good", outs).score).toBe(60);
    expect(computeReputation("flaky", outs)).toMatchObject({ score: 5, deliveryFailures: 1, refunds: 1, disputes: 1 });
    expect(computeReputation("drifty", outs).score).toBe(35);
  });

  it("ignores review events", () => {
    const outs = outcomesFromEvents(events.filter((e) => e.purchaseId === "p3"));
    expect(outs).toEqual([]);
    expect(computeReputation("shady", outcomesFromEvents(events)).score).toBe(45);
  });
});
