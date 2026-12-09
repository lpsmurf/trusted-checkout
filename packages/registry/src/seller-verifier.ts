import {
  CONCORDIUM_TESTNET_CAIP2, TESTNET_CIS8004, hashCanonical, sha256,
  type AgentCard, type AgentRef, type SellerVerification, type SellerVerifier
} from "@trusted-checkout/shared";
import { normaliseBadge, type BadgeChecker } from "./index.js";

/** Fetches the exact bytes hosted at a registry-verified agent_uri. */
export type CardFetcher = (uri: string) => Promise<string>;

const defaultFetchCard: CardFetcher = async (uri) => {
  const res = await fetch(uri, { headers: { accept: "application/json" }, redirect: "error", signal: AbortSignal.timeout(5000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.text();
};

/**
 * REAL seller verification against the hosted Agent Registry (GET /v1/check-badge via
 * HostedBadgeChecker). A seller is verified only if its badge resolves to an Active CIS-8004
 * agent in the trusted registry whose Agent Card hash matches the on-chain hash.
 * No fallback: no badge, or an unreachable API, means not verified.
 *
 * A valid badge only authenticates the card hosted at its registry agent_uri, so the card the seller
 * SUPPLIED is bound to it: we fetch the bytes at agent_uri and require them to equal the supplied card
 * (canonical JSON), require their SHA-256 to equal the on-chain metadata hash when the checker exposes
 * one, and require agent_uri to share an origin with the card's declared url. Otherwise someone else's
 * badge could vouch for an attacker card and its payTo.
 */
export class HostedRegistryVerifier implements SellerVerifier {
  readonly mode = "REAL" as const;

  constructor(
    private checker: BadgeChecker,
    private opts: { trustedRegistry?: string; network?: string; fetchCard?: CardFetcher } = {}
  ) {}

  private get registry() {
    return `${this.opts.network ?? CONCORDIUM_TESTNET_CAIP2}/${this.opts.trustedRegistry ?? TESTNET_CIS8004}`;
  }

  async verify(seller: { agentId: string; card: AgentCard; badge?: string | null }): Promise<SellerVerification> {
    const cardHash = cardHashOf(seller.card);
    const badge = seller.badge ? normaliseBadge(seller.badge) : "";
    if (!badge) {
      return {
        sellerAgentId: seller.agentId, verified: false, mode: this.mode, source: "hosted check-badge: no badge presented",
        badge: null, registry: this.registry, cardHash, issues: ["no Verified by Concordium badge"]
      };
    }
    let ref;
    try {
      ref = await this.checker.check(badge);
    } catch (e) {
      return {
        sellerAgentId: seller.agentId, verified: false, mode: this.mode, source: "hosted check-badge unreachable",
        badge, registry: this.registry, cardHash, issues: [`network error: ${(e as Error).message}`]
      };
    }
    const active = ref.status === "Active";
    const issues = [...ref.issues];
    if (!ref.valid && !issues.length) issues.push("badge not valid");
    if (!active) issues.push(`agent status is ${ref.status ?? "unknown"}, not Active`);
    if (!ref.cardHashMatches) issues.push("Agent Card hash does not match the on-chain hash");
    const badgeOk = ref.valid && active && ref.cardHashMatches;
    const bindingIssues = badgeOk ? await this.bindingIssues(ref, seller.card, cardHash) : [];
    issues.push(...bindingIssues);
    const verified = badgeOk && bindingIssues.length === 0;
    return {
      sellerAgentId: seller.agentId,
      verified,
      mode: this.mode,
      source: `hosted check-badge: ${verified ? "badge_valid" : "badge_invalid"}`,
      badge: ref.badge,
      registry: this.registry,
      cardHash,
      issues: verified ? [] : [...new Set(issues)]
    };
  }

  /** [] only if the supplied card is the card the registry authenticated for this badge. */
  private async bindingIssues(ref: AgentRef, card: AgentCard, cardHash: string | null): Promise<string[]> {
    if (!cardHash) return ["supplied Agent Card cannot be hashed"];
    if (!ref.agentUri) return ["registry returned no agent_uri; supplied Agent Card cannot be bound to the badge"];
    const issues: string[] = [];
    const uriOrigin = originOf(ref.agentUri);
    if (!uriOrigin) issues.push(`registry agent_uri ${ref.agentUri} is not an http(s) URL`);
    if (card.url && originOf(card.url) !== uriOrigin)
      issues.push(`supplied Agent Card url ${card.url} does not match the registry agent_uri ${ref.agentUri}`);
    let bytes: string;
    try {
      bytes = await (this.opts.fetchCard ?? defaultFetchCard)(ref.agentUri);
    } catch (e) {
      return [...issues, `could not fetch the registry Agent Card at ${ref.agentUri}: ${(e as Error).message}`];
    }
    // The registry reports on_chain.metadata_hash_hex: the fetched bytes must be exactly those pinned on chain.
    const onChain = ref.metadataHash;
    if (!onChain) issues.push("registry did not report the on-chain Agent Card hash");
    else if (sha256(bytes) !== onChain.toLowerCase().replace(/^0x/, ""))
      issues.push("registry Agent Card bytes do not match the on-chain metadata hash");
    let hosted: unknown;
    try { hosted = JSON.parse(bytes); } catch { return [...issues, "registry Agent Card is not valid JSON"]; }
    if (cardHashOf(hosted as AgentCard) !== cardHash)
      issues.push("supplied Agent Card does not match the card registered for this badge");
    return issues;
  }
}

/** sha256 of the canonical JSON of the card we were given (our own hash, not the on-chain metadata hash). */
function cardHashOf(card: AgentCard | undefined | null): string | null {
  if (!card) return null;
  try { return hashCanonical(card); } catch { return null; }
}

function originOf(u: string): string | null {
  try {
    const url = new URL(u);
    return url.protocol === "https:" || url.protocol === "http:" ? url.origin : null;
  } catch { return null; }
}
