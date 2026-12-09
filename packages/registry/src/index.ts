import type { AgentRef } from "@trusted-checkout/shared";
export * from "./card.js";
export * from "./mcp.js";
export * from "./submit.js";

export interface BadgeChecker {
  check(badge: string): Promise<AgentRef>;
}

/** Badge token address in short Base58 form (as the Agent Registry MCP uses), or CAIP-19 ".../cis-2:<base58>". */
export function normaliseBadge(raw: string): string {
  const s = raw.trim();
  const i = s.lastIndexOf("cis-2:");
  return i >= 0 ? s.slice(i + "cis-2:".length) : s;
}

/**
 * Resolves a Verified by Concordium badge with the hosted Agent Registry REST API
 * (GET /v1/check-badge/{badge}). That endpoint checks the on-chain CIS-8004 record
 * (agent_of → status), fetches the Agent Card and compares its SHA-256 to metadata_hash,
 * and validates the badge block. We additionally require the trusted registry contract.
 */
export class HostedBadgeChecker implements BadgeChecker {
  private cache = new Map<string, { at: number; ref: AgentRef }>();

  constructor(
    private apiBase: string,
    private network: "testnet" | "mainnet" = "testnet",
    private trustedRegistry: string,
    private ttlMs = 60_000,
    private fetchImpl: typeof fetch = fetch
  ) {}

  async check(rawBadge: string): Promise<AgentRef> {
    const badge = normaliseBadge(rawBadge);
    const hit = this.cache.get(badge);
    if (hit && Date.now() - hit.at < this.ttlMs) return hit.ref;

    const url = `${this.apiBase.replace(/\/$/, "")}/v1/check-badge/${encodeURIComponent(badge)}?network=${this.network}`;
    const res = await this.fetchImpl(url, { headers: { accept: "application/json" } });
    const body: any = await res.json().catch(() => ({}));
    const checks = body.checks ?? {};
    const registry = String(body.expected?.contracts?.cis8004 ?? "");
    // The registry API has reported the contract as "<index>.<subindex>" and as "<index>,<subindex>"; accept both.
    const canon = (c: string) => c.replace(/^.*:/, "").replace(",", ".");
    const registryOk = !registry || canon(registry) === canon(this.trustedRegistry);
    const ref: AgentRef = {
      badge,
      network: body.network ?? this.network,
      tokenId: body.token_id ?? null,
      ownerAccount: body.on_chain?.owner_account ?? null,
      status: body.on_chain?.status ?? null,
      agentUri: body.on_chain?.agent_uri ?? body.agent_uri ?? null,
      cardHashMatches: Boolean(checks.hash_matches_on_chain),
      badgePresent: Boolean(checks.badge_present),
      valid: res.ok && Boolean(body.badge_valid) && registryOk,
      issues: [
        ...(Array.isArray(body.issues) ? body.issues.map((i: any) => i.message ?? String(i)) : []),
        ...(res.ok ? [] : [body.message ?? `HTTP ${res.status}`]),
        ...(registryOk ? [] : [`registry ${registry} is not the trusted ${this.trustedRegistry}`])
      ]
    };
    if (!registryOk) ref.valid = false;
    this.cache.set(badge, { at: Date.now(), ref });
    return ref;
  }
}
export * from "./seller-verifier.js";
export * from "./card-validate.js";
