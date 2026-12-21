import type { AccountabilityPassport, AuditEvent } from "@trusted-checkout/shared";

const GENESIS_HASH = "0".repeat(64);
const ANCHOR_PREFIX = "TC1:";

/** Deterministic JSON serialisation (browser + Node safe, matches @trusted-checkout/shared). */
function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return "[" + value.map((v) => (v === undefined ? "null" : canonicalJson(v))).join(",") + "]";
  const keys = Object.keys(value as Record<string, unknown>).sort();
  const parts: string[] = [];
  for (const k of keys) {
    const v = (value as Record<string, unknown>)[k];
    if (v === undefined) continue;
    parts.push(JSON.stringify(k) + ":" + canonicalJson(v));
  }
  return "{" + parts.join(",") + "}";
}

async function sha256Hex(input: string): Promise<string> {
  const data = new TextEncoder().encode(input);
  const digest = await globalThis.crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

export interface PassportVerificationResult {
  ok: boolean;
  head: string;
  eventCount: number;
  error?: string;
}

/**
 * Browser-safe Accountability Passport verification for wallet Activity tabs.
 * Recomputes the full SHA-256 event hash chain using WebCrypto and checks it matches the passport.
 */
export async function verifyPassportChain(
  passport: Pick<AccountabilityPassport, "eventChainHead" | "eventCount">,
  events: readonly AuditEvent[]
): Promise<PassportVerificationResult> {
  let prev = GENESIS_HASH;
  for (let i = 0; i < events.length; i++) {
    const e = events[i]!;
    if (e.prevHash !== prev) {
      return { ok: false, head: prev, eventCount: events.length, error: `event ${i} (${e.eventId}): prevHash mismatch` };
    }
    const expected = await sha256Hex(
      canonicalJson({
        eventId: e.eventId,
        purchaseId: e.purchaseId,
        type: e.type,
        timestamp: e.timestamp,
        payload: e.payload,
        prevHash: e.prevHash,
      })
    );
    if (e.hash !== expected) {
      return { ok: false, head: prev, eventCount: events.length, error: `event ${i} (${e.eventId}): hash mismatch (tampered)` };
    }
    prev = e.hash;
  }

  if (events.length !== passport.eventCount) {
    return {
      ok: false,
      head: prev,
      eventCount: events.length,
      error: `eventCount mismatch: passport says ${passport.eventCount}, got ${events.length}`,
    };
  }
  if (prev !== passport.eventChainHead) {
    return {
      ok: false,
      head: prev,
      eventCount: events.length,
      error: `eventChainHead mismatch: passport says ${passport.eventChainHead}, computed ${prev}`,
    };
  }
  return { ok: true, head: prev, eventCount: events.length };
}

/** Verifies that an on-chain Memo or RegisterData UTF-8 payload matches `TC1:<chainHead>`. */
export function verifyAnchorPayload(payload: string, expectedChainHead: string): boolean {
  if (!/^[0-9a-f]{64}$/.test(expectedChainHead)) return false;
  return payload.trim() === `${ANCHOR_PREFIX}${expectedChainHead}`;
}
