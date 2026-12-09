import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { canonicalJson, sha256 } from "@trusted-checkout/shared";
import type { AuditEvent, AuditSink, Clock } from "@trusted-checkout/shared";

export const GENESIS_HASH = "0".repeat(64);

/**
 * Keys that must never appear in an audit payload (secrets, fulfilment codes, identity attributes).
 * Matched case-insensitively on the exact key, at any depth. Note: plain "name" is NOT denied
 * (seller/product names are fine); personal-name keys are.
 */
export const DENYLISTED_KEYS: readonly string[] = [
  "privateKey", "signKey", "signingKey", "secretKey", "seed", "seedPhrase", "mnemonic", "password", "secret",
  "fulfilmentCode", "fulfillmentCode", "esimCode", "activationCode",
  "phone", "phoneNumber", "email", "dob", "dateOfBirth", "nationality",
  "fullName", "firstName", "lastName", "givenName", "familyName", "legalName", "idDocNo", "idNumber"
];
const DENY = new Set(DENYLISTED_KEYS.map((k) => k.toLowerCase()));

export class AuditPayloadError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AuditPayloadError";
  }
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  if (v === null || typeof v !== "object" || Array.isArray(v)) return false;
  const proto = Object.getPrototypeOf(v);
  return proto === Object.prototype || proto === null;
}

/** Throws unless `value` is plain JSON data (no functions, Dates, Maps, NaN, cycles) and has no denylisted keys. */
export function assertSafePayload(value: unknown, path = "payload", seen = new Set<object>()): void {
  if (value === null) return;
  switch (typeof value) {
    case "string":
    case "boolean":
      return;
    case "number":
      if (!Number.isFinite(value)) throw new AuditPayloadError(`${path}: non-finite number`);
      return;
    case "object": {
      if (seen.has(value)) throw new AuditPayloadError(`${path}: circular reference`);
      seen.add(value);
      if (Array.isArray(value)) {
        value.forEach((v, i) => assertSafePayload(v, `${path}[${i}]`, seen));
      } else {
        if (!isPlainObject(value)) throw new AuditPayloadError(`${path}: not a plain JSON object`);
        for (const [k, v] of Object.entries(value)) {
          if (DENY.has(k.toLowerCase())) throw new AuditPayloadError(`${path}.${k}: denylisted key (secret/PII must never be logged)`);
          if (v === undefined) continue;
          assertSafePayload(v, `${path}.${k}`, seen);
        }
      }
      seen.delete(value);
      return;
    }
    default:
      throw new AuditPayloadError(`${path}: unsupported ${typeof value}`);
  }
}

export function computeEventHash(e: Omit<AuditEvent, "hash">): string {
  return sha256(canonicalJson({
    eventId: e.eventId,
    purchaseId: e.purchaseId,
    type: e.type,
    timestamp: e.timestamp,
    payload: e.payload,
    prevHash: e.prevHash
  }));
}

export function sequentialIds(prefix = "evt-", start = 1): () => string {
  let n = start;
  return () => `${prefix}${String(n++).padStart(6, "0")}`;
}

export interface AuditChainOptions {
  clock?: Clock;
  idGen?: () => string;
  /** existing events to continue from (not re-written to filePath) */
  events?: AuditEvent[];
  /** if set, every appended event is also written synchronously as one JSONL line */
  filePath?: string;
}

/** Append-only, hash-linked audit log. Each event commits to the previous event's hash. */
export class AuditChain implements AuditSink {
  private readonly log: AuditEvent[];
  private readonly clock: Clock;
  private readonly idGen: () => string;
  private readonly filePath?: string;

  constructor(opts: AuditChainOptions = {}) {
    this.log = (opts.events ?? []).map((e) => structuredClone(e));
    this.clock = opts.clock ?? (() => new Date());
    this.idGen = opts.idGen ?? sequentialIds("evt-", this.log.length + 1);
    this.filePath = opts.filePath;
  }

  append(purchaseId: string, type: string, payload: Record<string, unknown>): AuditEvent {
    if (typeof purchaseId !== "string" || !purchaseId) throw new AuditPayloadError("purchaseId required");
    if (typeof type !== "string" || !type) throw new AuditPayloadError("type required");
    if (!isPlainObject(payload)) throw new AuditPayloadError("payload: not a plain JSON object");
    assertSafePayload(payload);
    // normalise (drop undefined) and detach from caller's object
    const cleanPayload = JSON.parse(canonicalJson(payload)) as Record<string, unknown>;
    const base = {
      eventId: this.idGen(),
      purchaseId,
      type,
      timestamp: this.clock().toISOString(),
      payload: cleanPayload,
      prevHash: this.head()
    };
    const event: AuditEvent = { ...base, hash: computeEventHash(base) };
    if (this.filePath) appendFileSync(this.filePath, JSON.stringify(event) + "\n", "utf8");
    this.log.push(event);
    return structuredClone(event);
  }

  events(): AuditEvent[] {
    return this.log.map((e) => structuredClone(e));
  }

  head(): string {
    return this.log.length ? this.log[this.log.length - 1]!.hash : GENESIS_HASH;
  }

  forPurchase(purchaseId: string): AuditEvent[] {
    return this.log.filter((e) => e.purchaseId === purchaseId).map((e) => structuredClone(e));
  }
}

export type VerifyResult =
  | { ok: true; head: string; count: number }
  | { ok: false; index: number; eventId: string; reason: string };

/** Recomputes every hash and checks every prevHash link from GENESIS_HASH. */
export function verifyChain(events: AuditEvent[]): VerifyResult {
  let prev = GENESIS_HASH;
  for (let i = 0; i < events.length; i++) {
    const e = events[i]!;
    const eventId = typeof e?.eventId === "string" ? e.eventId : "";
    if (e.prevHash !== prev) return { ok: false, index: i, eventId, reason: "prevHash does not link to the previous event" };
    let recomputed: string;
    try {
      recomputed = computeEventHash(e);
    } catch (err) {
      return { ok: false, index: i, eventId, reason: `cannot hash event: ${(err as Error).message}` };
    }
    if (recomputed !== e.hash) return { ok: false, index: i, eventId, reason: "hash mismatch (event content was modified)" };
    prev = e.hash;
  }
  return { ok: true, head: prev, count: events.length };
}

export function readJsonl(path: string): AuditEvent[] {
  return readFileSync(path, "utf8")
    .split("\n")
    .filter((l) => l.trim() !== "")
    .map((l) => JSON.parse(l) as AuditEvent);
}

export function writeJsonl(path: string, events: AuditEvent[]): void {
  writeFileSync(path, events.map((e) => JSON.stringify(e) + "\n").join(""), "utf8");
}

/** Deep copy of `events` with `mutate` applied to the event at `index`, WITHOUT rehashing (for tamper demos). */
export function tamperCopy(events: AuditEvent[], index: number, mutate: (e: AuditEvent) => void): AuditEvent[] {
  const copy = events.map((e) => structuredClone(e));
  if (index < 0 || index >= copy.length) throw new RangeError(`tamperCopy: index ${index} out of range`);
  mutate(copy[index]!);
  return copy;
}
