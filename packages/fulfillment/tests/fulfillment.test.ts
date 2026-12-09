import { describe, expect, it } from "vitest";
import type { AuditEvent, AuditSink, PurchaseState, Quote } from "@trusted-checkout/shared";
import {
  InvalidTransitionError, PurchaseStateMachine, SimulatedFulfilment, StoreReceiptFulfilment, TRANSITIONS,
  deliverProtected, deliveryEvidenceHash, isTerminal
} from "../src/index.js";

class MemorySink implements AuditSink {
  events: AuditEvent[] = [];
  append(purchaseId: string, type: string, payload: Record<string, unknown>): AuditEvent {
    const e: AuditEvent = { eventId: `e${this.events.length + 1}`, purchaseId, type, timestamp: "2026-12-09T10:00:00.000Z", payload, prevHash: "", hash: "" };
    this.events.push(e);
    return e;
  }
}

const quote: Quote = {
  quoteId: "q-1", sellerAgentId: "seller-a", productId: "esim-eu-5gb", category: "esim", description: "EU 5GB",
  price: { amount: 1299, asset: "EUR", decimals: 2 }, payTo: "ccd-addr", expiresAt: "2026-12-09T10:15:00.000Z"
};
const input = { purchaseId: "p-1", quote, paymentTxHash: "ab".repeat(32) };

const ALL: PurchaseState[] = ["requested", "approved", "payment_pending", "paid", "delivered", "completed", "blocked", "payment_failed", "delivery_failed", "refund_pending", "refunded"];
const VALID: [PurchaseState, PurchaseState][] = [
  ["requested", "approved"], ["requested", "blocked"], ["approved", "payment_pending"], ["payment_pending", "paid"],
  ["payment_pending", "payment_failed"], ["paid", "delivered"], ["paid", "delivery_failed"], ["paid", "refund_pending"],
  ["delivery_failed", "refund_pending"], ["refund_pending", "refunded"], ["delivered", "completed"]
];

describe("PurchaseStateMachine", () => {
  it("transition table matches the spec exactly", () => {
    const table = ALL.flatMap((f) => TRANSITIONS[f].map((t) => [f, t]));
    expect(table.sort()).toEqual([...VALID].sort());
  });

  it.each(VALID)("allows %s -> %s and writes state event", (from, to) => {
    const sink = new MemorySink();
    const sm = new PurchaseStateMachine("p-1", sink, from);
    expect(sm.transition(to, { note: "x" })).toBe(to);
    expect(sm.state).toBe(to);
    expect(sm.history).toEqual([from, to]);
    expect(sink.events).toHaveLength(1);
    expect(sink.events[0]).toMatchObject({ purchaseId: "p-1", type: `state.${to}`, payload: { from, to, note: "x" } });
  });

  const invalid = ALL.flatMap((f) => ALL.filter((t) => !VALID.some(([a, b]) => a === f && b === t)).map((t) => [f, t] as [PurchaseState, PurchaseState]));
  it.each(invalid)("rejects %s -> %s without writing an event", (from, to) => {
    const sink = new MemorySink();
    const sm = new PurchaseStateMachine("p-1", sink, from);
    expect(() => sm.transition(to)).toThrow(InvalidTransitionError);
    expect(sm.state).toBe(from);
    expect(sink.events).toHaveLength(0);
  });

  it("payload cannot override from/to", () => {
    const sink = new MemorySink();
    new PurchaseStateMachine("p-1", sink).transition("approved", { from: "x", to: "y" });
    expect(sink.events[0]!.payload).toMatchObject({ from: "requested", to: "approved" });
  });

  it("isTerminal", () => {
    expect(["completed", "blocked", "payment_failed", "refunded"].every((s) => isTerminal(s as PurchaseState))).toBe(true);
    expect(isTerminal("paid")).toBe(false);
    expect(isTerminal("refund_pending")).toBe(false);
  });
});

describe("adapters", () => {
  it("simulated code is deterministic and formatted", async () => {
    const a = await new SimulatedFulfilment().deliver(input);
    const b = await new SimulatedFulfilment().deliver(input);
    expect(a).toEqual(b);
    expect(a.ok).toBe(true);
    expect(a.mode).toBe("SIMULATED");
    expect(a.secret).toMatch(/^SIM-ESIM-[0-9A-F]{4}-[0-9A-F]{4}$/);
    expect(a.reference).toMatch(/^sim-order-[0-9a-f]{8}$/);
    expect(a.evidenceHash).toBe(deliveryEvidenceHash(input, a.reference, a.secret!));
    const c = await new SimulatedFulfilment().deliver({ ...input, purchaseId: "p-2" });
    expect(c.secret).not.toBe(a.secret);
  });

  it("simulated failFor", async () => {
    const r = await new SimulatedFulfilment({ failFor: new Set(["seller-a"]) }).deliver(input);
    expect(r.ok).toBe(false);
    expect(r.secret).toBeUndefined();
    expect(r.error).toBeTruthy();
  });

  it("store receipt adapter", async () => {
    const r = await new StoreReceiptFulfilment().deliver({ ...input, providerReceipt: "TESTNET-ESIM-1A2B3C4D" });
    expect(r).toMatchObject({ ok: true, mode: "REAL", reference: "TESTNET-ESIM", secret: "TESTNET-ESIM-1A2B3C4D" });
    expect(r.evidenceHash).toMatch(/^[0-9a-f]{64}$/);
    const none = await new StoreReceiptFulfilment().deliver(input);
    expect(none.ok).toBe(false);
    expect(none.mode).toBe("REAL");
  });
});

describe("deliverProtected", () => {
  const paid = (sink: MemorySink) => {
    const sm = new PurchaseStateMachine("p-1", sink);
    sm.transition("approved");
    sm.transition("payment_pending");
    sm.transition("paid", { txHash: input.paymentTxHash });
    return sm;
  };

  it("happy path writes events in order and ends completed", async () => {
    const sink = new MemorySink();
    const sm = paid(sink);
    const r = await deliverProtected(sm, new SimulatedFulfilment(), input);
    expect(r.ok).toBe(true);
    expect(sm.state).toBe("completed");
    expect(sm.history).toEqual(["requested", "approved", "payment_pending", "paid", "delivered", "completed"]);
    expect(sink.events.map((e) => e.type)).toEqual(["state.approved", "state.payment_pending", "state.paid", "state.delivered", "state.completed"]);
    expect(sink.events[3]!.payload).toMatchObject({ evidenceHash: r.evidenceHash, mode: "SIMULATED" });
    expect(sink.events[4]!.payload).toMatchObject({ sellerAgentId: "seller-a", amount: 1299 });
    expect(JSON.stringify(sink.events)).not.toContain(r.secret!);
  });

  it("secret from a real store receipt never appears in audit events", async () => {
    const sink = new MemorySink();
    const sm = paid(sink);
    const r = await deliverProtected(sm, new StoreReceiptFulfilment(), { ...input, providerReceipt: "TESTNET-ESIM-1A2B3C4D" });
    expect(r.secret).toBe("TESTNET-ESIM-1A2B3C4D");
    expect(JSON.stringify(sink.events)).not.toContain("1A2B3C4D");
  });

  it("delivery failure ends in refund_pending with manual refund", async () => {
    const sink = new MemorySink();
    const sm = paid(sink);
    const adapter = new SimulatedFulfilment({ failFor: new Set(["seller-a"]) });
    let calls = 0;
    const counting = { mode: adapter.mode, deliver: (i: typeof input) => { calls++; return adapter.deliver(i); } };
    const r = await deliverProtected(sm, counting, input);
    expect(r.ok).toBe(false);
    expect(calls).toBe(1);
    expect(sm.state).toBe("refund_pending");
    expect(sink.events.slice(-2).map((e) => e.type)).toEqual(["state.delivery_failed", "state.refund_pending"]);
    expect(String(sink.events.at(-1)!.payload.note)).toMatch(/manual/i);
  });

  it("adapter exceptions are treated as delivery failure", async () => {
    const sink = new MemorySink();
    const sm = paid(sink);
    const r = await deliverProtected(sm, { mode: "REAL", deliver: async () => { throw new Error("store down"); } }, input);
    expect(r.ok).toBe(false);
    expect(sm.state).toBe("refund_pending");
  });

  it("requires paid state", async () => {
    const sink = new MemorySink();
    const sm = new PurchaseStateMachine("p-1", sink);
    await expect(deliverProtected(sm, new SimulatedFulfilment(), input)).rejects.toThrow(InvalidTransitionError);
    expect(sink.events).toHaveLength(0);
  });
});
