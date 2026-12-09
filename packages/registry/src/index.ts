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
 * Plausible normalised badge: 1-64 characters of [A-Za-z0-9_-] (Base58 token addresses plus the
 * mock/demo ids). Anything else is rejected before it can reach a log or the registry.
 */
export function isPlausibleBadge(badge: string): boolean {
  return /^[A-Za-z0-9_-]{1,64}$/.test(badge);
}

/**
 * Resolves a Verified by Concordium badge with the hosted Agent Registry REST API
 * (GET /v1/check-badge/{badge}). That endpoint checks the on-chain CIS-8004 record
 * (agent_of → status), fetches the Agent Card and compares its SHA-256 to metadata_hash,
 * and validates the badge block. We additionally require the trusted registry contract.
 */
export class HostedBadgeChecker implements BadgeChecker {
  private cache = new Map<string, { at: number; ref: AgentRef }>();
  static readonly MAX_CACHE = 1000;
  static readonly TIMEOUT_MS = 5000;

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
    const res = await this.fetchImpl(url, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(HostedBadgeChecker.TIMEOUT_MS) });
    let parsed = true;
    const body: any = await res.json().catch(() => { parsed = false; return {}; });
    const checks = body.checks ?? {};
    const registry = String(body.expected?.contracts?.cis8004 ?? "");
    // The registry API has reported the contract as "<index>.<subindex>" and as "<index>,<subindex>"; accept both.
    const canon = (c: string) => c.replace(/^.*:/, "").replace(",", ".");
    // The contract field must be present: a response that omits it is not proof of the trusted registry.
    const registryOk = registry !== "" && canon(registry) === canon(this.trustedRegistry);
    const ref: AgentRef = {
      badge,
      network: body.network ?? this.network,
      tokenId: body.token_id ?? null,
      ownerAccount: body.on_chain?.owner_account ?? null,
      status: body.on_chain?.status ?? null,
      agentUri: body.on_chain?.agent_uri ?? body.agent_uri ?? null,
      metadataHash: typeof body.on_chain?.metadata_hash_hex === "string" ? body.on_chain.metadata_hash_hex.toLowerCase() : null,
      cardHashMatches: Boolean(checks.hash_matches_on_chain),
      badgePresent: Boolean(checks.badge_present),
      valid: res.ok && Boolean(body.badge_valid) && registryOk,
      issues: [
        ...(Array.isArray(body.issues) ? body.issues.map((i: any) => i.message ?? String(i)) : []),
        ...(res.ok ? [] : [body.message ?? `HTTP ${res.status}`]),
        ...(registryOk ? [] : [`registry ${registry || "(not reported)"} is not the trusted ${this.trustedRegistry}`])
      ]
    };
    if (!registryOk) ref.valid = false;
    // Only cache answers the registry actually gave; errors and unparsable bodies are retried next time.
    if (res.ok && parsed) {
      this.cache.delete(badge);
      this.cache.set(badge, { at: Date.now(), ref });
      while (this.cache.size > HostedBadgeChecker.MAX_CACHE) this.cache.delete(this.cache.keys().next().value!);
    }
    return ref;
  }
}
export * from "./seller-verifier.js";
export * from "./card-validate.js";
