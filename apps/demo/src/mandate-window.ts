import type { Mandate } from "@trusted-checkout/shared";
import { mandateStatus } from "@trusted-checkout/mandates";

/**
 * The mandate a demo run uses. SIMULATED settlement refreshes the validity window to
 * [now - 1 min, now + 24 h] so the offline demo works any day. REAL settlement uses the mandate
 * exactly as stored: refreshing it would make an expired mandate spend real money again.
 */
export function mandateForRun<T extends Record<string, unknown>>(raw: T, settlementMode: "REAL" | "SIMULATED", now: Date): { mandate: T; refreshed: boolean } {
  if (settlementMode === "REAL") return { mandate: raw, refreshed: false };
  return {
    mandate: { ...raw, issuedAt: new Date(now.getTime() - 60_000).toISOString(), expiresAt: new Date(now.getTime() + 24 * 3600_000).toISOString() },
    refreshed: true
  };
}

/** Why a stored mandate cannot be used for a REAL run (operator message), or null when it is active. */
export function realMandateProblem(m: Mandate, now: Date): string | null {
  const status = mandateStatus(m, now);
  if (status === "active") return null;
  const when = status === "expired" ? ` (expired ${m.expiresAt})` : status === "not_yet_valid" ? ` (valid from ${m.issuedAt})` : "";
  return `mandate ${m.id} is ${status}${when}; REAL settlement uses data/mandate.json as stored. Re-issue the mandate (new issuedAt/expiresAt, signed off by the principal) before paying.`;
}
