import { readFileSync } from "node:fs";
import { hashCanonical } from "@trusted-checkout/shared";
import type { AgentCard, IntegrationMode, SellerVerification, SellerVerifier } from "@trusted-checkout/shared";

export interface LocalRegistryEntry {
  agentId: string;
  /** hashCanonical(card) */
  cardHash: string;
  status: "Active" | "Revoked";
  badge: string | null;
  registry: string;
}

export const LOCAL_REGISTRY_SOURCE = "local registry fixture (SIMULATED)";

/** Checks a seller's card against a local registry fixture. Never claims REAL. */
export class LocalRegistryVerifier implements SellerVerifier {
  readonly mode: IntegrationMode = "SIMULATED";
  private readonly entries: readonly LocalRegistryEntry[];
  constructor(entries: readonly LocalRegistryEntry[]) {
    this.entries = entries.map((e) => ({ ...e }));
  }

  async verify(seller: { agentId: string; card: AgentCard; badge?: string | null }): Promise<SellerVerification> {
    const cardHash = hashCanonical(seller.card);
    const mine = this.entries.filter((e) => e.agentId === seller.agentId);
    const base = { sellerAgentId: seller.agentId, mode: this.mode, source: LOCAL_REGISTRY_SOURCE, cardHash };
    if (mine.length === 0)
      return { ...base, verified: false, badge: seller.badge ?? null, registry: null, issues: [`${seller.agentId} is not registered in the local registry`] };

    const match = mine.find((e) => e.status === "Active" && e.cardHash === cardHash);
    if (match) return { ...base, verified: true, badge: match.badge, registry: match.registry, issues: [] };

    const issues: string[] = [];
    for (const e of mine) {
      if (e.status !== "Active") issues.push(`registry entry in ${e.registry} has status ${e.status}`);
      if (e.cardHash !== cardHash) issues.push(`card hash mismatch: registry has ${e.cardHash}, presented card hashes to ${cardHash}`);
    }
    return { ...base, verified: false, badge: mine[0].badge, registry: mine[0].registry, issues };
  }
}

/**
 * Uses `primary` (e.g. the hosted REAL badge check) for sellers with a badge; otherwise, or if it throws, `fallback`.
 * With `badgeless: "primary"` a seller without a badge is also judged by `primary` (the hosted check refuses it:
 * "no Verified by Concordium badge"), so a live run never falls back to the fixture just because a seller has no badge.
 */
export class CompositeVerifier implements SellerVerifier {
  readonly mode: IntegrationMode;
  constructor(
    private readonly primary: SellerVerifier,
    private readonly fallback: SellerVerifier,
    private readonly opts: { badgeless?: "primary" | "fallback" } = {},
  ) {
    this.mode = primary.mode;
  }

  async verify(seller: { agentId: string; card: AgentCard; badge?: string | null }): Promise<SellerVerification> {
    if (seller.badge || this.opts.badgeless === "primary") {
      try {
        return await this.primary.verify(seller);
      } catch (err) {
        const r = await this.fallback.verify(seller);
        return { ...r, issues: [`primary verifier failed: ${err instanceof Error ? err.message : String(err)}`, ...r.issues] };
      }
    }
    return this.fallback.verify(seller);
  }
}

function isEntry(v: unknown): v is LocalRegistryEntry {
  if (typeof v !== "object" || v === null) return false;
  const e = v as Record<string, unknown>;
  return typeof e.agentId === "string" && typeof e.cardHash === "string" && /^[0-9a-f]{64}$/.test(e.cardHash)
    && (e.status === "Active" || e.status === "Revoked") && (e.badge === null || typeof e.badge === "string") && typeof e.registry === "string";
}

/** Load registry entries from a JSON file: either an array or `{ entries: [...] }`. */
export function loadLocalRegistry(path: string): LocalRegistryEntry[] {
  const raw: unknown = JSON.parse(readFileSync(path, "utf8"));
  const list = Array.isArray(raw) ? raw : (raw as { entries?: unknown }).entries;
  if (!Array.isArray(list) || !list.every(isEntry)) throw new Error(`loadLocalRegistry: ${path} is not a valid registry file`);
  return list.map((e) => ({ ...e }));
}
