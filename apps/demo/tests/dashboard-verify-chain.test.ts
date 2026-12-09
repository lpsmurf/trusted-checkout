import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { verifyChain, computeEventHash } from "@trusted-checkout/audit-passport";
import { verifyRun, computeEventHash as browserHash } from "../../dashboard/verify-chain.js";

const here = new URL("../../dashboard/", import.meta.url);
const load = (rel: string) => JSON.parse(readFileSync(new URL(rel, here), "utf8"));
const runs: [string, any][] = [["published run.json", load("../store-api/public/dashboard/run.json")], ["sample-run.json", load("./sample-run.json")]];
const dataRuns = new URL("../../data/runs/", here);
if (existsSync(dataRuns)) for (const d of readdirSync(dataRuns)) {
  const f = new URL(`${d}/run.json`, dataRuns);
  if (existsSync(f)) runs.push([`data/runs/${d}`, JSON.parse(readFileSync(f, "utf8"))]);
}

describe("dashboard verify-chain.js (same function the browser runs)", () => {
  for (const [name, run] of runs) {
    it(`${name}: matches the server-side verifier`, async () => {
      expect(verifyChain(run.events).ok).toBe(true);
      for (const e of run.events) expect(await browserHash(e)).toBe(computeEventHash(e));
      const r = await verifyRun(run);
      expect(r.reasons).toEqual([]);
      expect(r.ok).toBe(true);
    });
  }

  const base = () => structuredClone(runs[0]![1]);
  const mutations: [string, (r: any) => void][] = [
    ["edited payload", (r) => { r.events[3].payload.note = "edited"; }],
    ["edited type", (r) => { r.events[2].type = "policy.allowed"; }],
    ["edited timestamp", (r) => { r.events[1].timestamp = "2030-01-01T00:00:00.000Z"; }],
    ["broken prevHash link", (r) => { r.events[4].prevHash = "1".repeat(64); }],
    ["non-genesis first event", (r) => { r.events[0].prevHash = "1".repeat(64); }],
    ["dropped last event", (r) => { r.events.pop(); }],
    ["empty chain", (r) => { r.events = []; }],
    ["missing events", (r) => { delete r.events; }],
    ["malformed event", (r) => { r.events[1] = "x"; }],
    ["chain head mismatch", (r) => { r.chain.head = "2".repeat(64); }],
    ["chain count mismatch", (r) => { r.chain.count += 1; }],
    ["passport head mismatch", (r) => { r.passport.eventChainHead = "3".repeat(64); }],
    ["anchor head mismatch", (r) => { r.anchor.chainHead = "4".repeat(64); }],
    ["no chain block", (r) => { delete r.chain; }],
    ["self-reported chain failure", (r) => { r.chain.ok = false; }],
  ];
  for (const [name, mutate] of mutations) {
    it(`rejects: ${name}`, async () => {
      const r = base(); mutate(r);
      expect((await verifyRun(r)).ok).toBe(false);
    });
  }
  it("tampering with an event content but keeping hashes consistent links is caught by the hash recompute", async () => {
    const r = base(); r.events[5].payload = { ...r.events[5].payload, amount: 1 };
    const res = await verifyRun(r);
    expect(res.ok).toBe(false);
    expect(res.brokenAt).toBe(5);
    expect(res.reasons[0]).toMatch(/hash mismatch/);
  });
});
