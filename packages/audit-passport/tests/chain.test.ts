import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { canonicalJson, sha256 } from "@trusted-checkout/shared";
import { AuditChain, GENESIS_HASH, readJsonl, tamperCopy, verifyChain, writeJsonl } from "../src/index.js";
import { newChain, sampleChain } from "./fixtures.js";

describe("AuditChain", () => {
  it("starts at the genesis hash and links events", () => {
    const c = newChain();
    expect(c.head()).toBe(GENESIS_HASH);
    const e1 = c.append("p-1", "a", { x: 1 });
    const e2 = c.append("p-1", "b", { y: 2 });
    expect(e1.prevHash).toBe(GENESIS_HASH);
    expect(e2.prevHash).toBe(e1.hash);
    expect(c.head()).toBe(e2.hash);
    expect(e1.eventId).toBe("evt-000001");
    expect(e1.timestamp).toBe("2026-12-09T10:00:00.000Z");
    expect(e1.hash).toBe(sha256(canonicalJson({ eventId: e1.eventId, purchaseId: "p-1", type: "a", timestamp: e1.timestamp, payload: { x: 1 }, prevHash: GENESIS_HASH })));
  });

  it("is deterministic with a fixed clock and ids", () => {
    expect(sampleChain().head()).toBe(sampleChain().head());
    expect(sampleChain().events()).toEqual(sampleChain().events());
  });

  it("default idGen is sequential and deterministic", () => {
    const c = new AuditChain({ clock: () => new Date(0) });
    expect(c.append("p", "t", {}).eventId).toBe("evt-000001");
    expect(c.append("p", "t", {}).eventId).toBe("evt-000002");
  });

  it("events() returns a copy", () => {
    const c = sampleChain();
    c.events()[0]!.payload.category = "hacked";
    expect(verifyChain(c.events()).ok).toBe(true);
  });

  it("forPurchase filters", () => {
    const c = sampleChain();
    c.append("p-2", "x", {});
    expect(c.forPurchase("p-1")).toHaveLength(4);
    expect(c.forPurchase("p-2")).toHaveLength(1);
  });

  it("continues an existing chain", () => {
    const base = sampleChain().events();
    const c = new AuditChain({ events: base, clock: () => new Date(0) });
    const e = c.append("p-1", "more", {});
    expect(e.prevHash).toBe(base[base.length - 1]!.hash);
    expect(e.eventId).toBe("evt-000005");
    expect(verifyChain(c.events()).ok).toBe(true);
  });

  it("rejects non-plain payloads", () => {
    const c = newChain();
    expect(() => c.append("p", "t", new Date() as never)).toThrow();
    expect(() => c.append("p", "t", [] as never)).toThrow();
    expect(() => c.append("p", "t", { f: () => 1 })).toThrow();
    expect(() => c.append("p", "t", { d: new Date() })).toThrow();
    expect(() => c.append("p", "t", { n: Number.NaN })).toThrow();
    const cyc: Record<string, unknown> = {};
    cyc.self = cyc;
    expect(() => c.append("p", "t", cyc)).toThrow();
    expect(c.events()).toHaveLength(0);
  });

  it.each(["privateKey", "signKey", "seed", "mnemonic", "fulfilmentCode", "esimCode", "activationCode", "phone", "phoneNumber", "email", "dob", "nationality", "secret", "EMAIL"])(
    "rejects denylisted key %s, even nested", (key) => {
      const c = newChain();
      expect(() => c.append("p", "t", { [key]: "x" })).toThrow(/denylisted/);
      expect(() => c.append("p", "t", { a: { b: [{ [key]: "x" }] } })).toThrow(/denylisted/);
      expect(c.events()).toHaveLength(0);
    }
  );

  it("allows sellerName / name-like business keys", () => {
    const c = newChain();
    expect(() => c.append("p", "t", { sellerName: "Seller A", productName: "eSIM", name: "Seller A" })).not.toThrow();
  });
});

describe("verifyChain", () => {
  it("passes a valid chain", () => {
    const ev = sampleChain().events();
    expect(verifyChain(ev)).toEqual({ ok: true, head: ev[3]!.hash, count: 4 });
    expect(verifyChain([])).toEqual({ ok: true, head: GENESIS_HASH, count: 0 });
  });

  it("detects a modified older payload at that index", () => {
    const bad = tamperCopy(sampleChain().events(), 1, (e) => { e.payload.sellerName = "Evil"; });
    const r = verifyChain(bad);
    expect(r).toMatchObject({ ok: false, index: 1, eventId: "evt-000002" });
  });

  it("detects a rehashed edit via the next link", () => {
    const bad = tamperCopy(sampleChain().events(), 1, (e) => {
      e.payload.sellerName = "Evil";
      e.hash = sha256(canonicalJson({ eventId: e.eventId, purchaseId: e.purchaseId, type: e.type, timestamp: e.timestamp, payload: e.payload, prevHash: e.prevHash }));
    });
    expect(verifyChain(bad)).toMatchObject({ ok: false, index: 2 });
  });

  it("detects a deleted event", () => {
    const ev = sampleChain().events();
    ev.splice(1, 1);
    expect(verifyChain(ev)).toMatchObject({ ok: false, index: 1 });
  });

  it("detects reordering", () => {
    const ev = sampleChain().events();
    [ev[1], ev[2]] = [ev[2]!, ev[1]!];
    expect(verifyChain(ev)).toMatchObject({ ok: false, index: 1 });
  });

  it("tamperCopy does not mutate the original", () => {
    const ev = sampleChain().events();
    tamperCopy(ev, 0, (e) => { e.type = "x"; });
    expect(verifyChain(ev).ok).toBe(true);
    expect(() => tamperCopy(ev, 9, () => {})).toThrow(RangeError);
  });
});

describe("JSONL", () => {
  it("roundtrips via writeJsonl/readJsonl", () => {
    const dir = mkdtempSync(join(tmpdir(), "audit-"));
    const ev = sampleChain().events();
    writeJsonl(join(dir, "a.jsonl"), ev);
    expect(readJsonl(join(dir, "a.jsonl"))).toEqual(ev);
  });

  it("appends one line per event when filePath is set", () => {
    const dir = mkdtempSync(join(tmpdir(), "audit-"));
    const f = join(dir, "live.jsonl");
    const c = newChain(f);
    c.append("p", "a", { x: 1 });
    c.append("p", "b", { x: 2 });
    expect(readFileSync(f, "utf8").trim().split("\n")).toHaveLength(2);
    const back = readJsonl(f);
    expect(back).toEqual(c.events());
    expect(verifyChain(back).ok).toBe(true);
  });
});
