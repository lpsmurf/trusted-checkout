// Browser/Node audit-chain verifier. Mirrors packages/audit-passport/src/chain.ts
// (computeEventHash + verifyChain) and packages/shared/src/canonical.ts (canonicalJson):
//   hash = SHA-256( canonicalJson({ eventId, purchaseId, type, timestamp, payload, prevHash }) )
// canonicalJson = keys sorted by code unit, no whitespace, undefined object values dropped.
// Uses only Web Crypto (crypto.subtle), so the same file runs in the dashboard and under node.

export const GENESIS_HASH = "0".repeat(64);

export function canonicalJson(value) {
  if (value === null) return "null";
  switch (typeof value) {
    case "boolean": return value ? "true" : "false";
    case "number":
      if (!Number.isFinite(value)) throw new TypeError("canonicalJson: non-finite number");
      return JSON.stringify(value);
    case "string": return JSON.stringify(value);
    case "object": {
      if (Array.isArray(value)) return "[" + value.map((v) => canonicalJson(v === undefined ? null : v)).join(",") + "]";
      const keys = Object.keys(value).filter((k) => value[k] !== undefined).sort();
      return "{" + keys.map((k) => JSON.stringify(k) + ":" + canonicalJson(value[k])).join(",") + "}";
    }
    default: throw new TypeError(`canonicalJson: unsupported ${typeof value}`);
  }
}

export async function sha256Hex(text) {
  const buf = await globalThis.crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, "0")).join("");
}

export const computeEventHash = (e) => sha256Hex(canonicalJson({
  eventId: e.eventId, purchaseId: e.purchaseId, type: e.type, timestamp: e.timestamp, payload: e.payload, prevHash: e.prevHash
}));

const isHash = (s) => typeof s === "string" && /^[0-9a-f]{64}$/.test(s);
const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);

/**
 * Verifies a run file's audit chain. Returns { ok, brokenAt, reasons[] }.
 * ok is true only if: events is a non-empty well-formed array; the first prevHash is the genesis value;
 * every prevHash links; every hash is recomputed and matches; the head equals chain.head, the passport's
 * eventChainHead and (when present) the anchor's chainHead; and the counts match chain.count / passport.eventCount.
 */
export async function verifyRun(run) {
  const reasons = [];
  let brokenAt = -1;
  const fail = (msg, at) => { reasons.push(msg); if (brokenAt < 0 && at != null) brokenAt = at; };
  const events = run?.events;
  if (!Array.isArray(events) || events.length === 0) return { ok: false, brokenAt: -1, reasons: ["no audit events (empty or missing chain)"] };

  let prev = GENESIS_HASH;
  for (let i = 0; i < events.length; i++) {
    const e = events[i];
    if (!isObj(e) || ["eventId", "purchaseId", "type", "timestamp"].some((k) => typeof e[k] !== "string") || !isObj(e.payload) || !isHash(e.prevHash) || !isHash(e.hash)) {
      fail(`event #${i + 1} is malformed`, i); break;
    }
    if (e.prevHash !== prev) { fail(i === 0 ? "first event does not start at the genesis hash" : `event #${i + 1} prevHash does not link to the previous event`, i); break; }
    let recomputed;
    try { recomputed = await computeEventHash(e); } catch (err) { fail(`event #${i + 1} cannot be hashed: ${err.message}`, i); break; }
    if (recomputed !== e.hash) { fail(`event #${i + 1} hash mismatch (content was modified)`, i); break; }
    prev = e.hash;
  }
  if (reasons.length) return { ok: false, brokenAt, reasons };

  const head = prev;
  const headFail = (msg) => fail(msg, events.length - 1);
  if (!isObj(run.chain) || !isHash(run.chain.head)) headFail("run has no chain head");
  else {
    if (run.chain.head !== head) headFail("chain head does not match the recomputed head");
    if (run.chain.count !== events.length) headFail("chain event count does not match");
    if (run.chain.ok === false) headFail("run reports its own chain as failed");
  }
  if (!isObj(run.passport)) headFail("run has no passport to compare the head with");
  else {
    if (run.passport.eventChainHead !== head) headFail("passport head does not match the chain");
    if (run.passport.eventCount !== events.length) headFail("passport event count does not match");
  }
  if (run.anchor && run.anchor.chainHead !== head) headFail("anchor head does not match the chain");
  return { ok: reasons.length === 0, brokenAt, reasons, head, count: events.length };
}
