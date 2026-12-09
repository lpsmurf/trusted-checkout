import {
  CONCORDIUM_TESTNET_CAIP2, TESTNET_CIS8004, hashCanonical,
  type AgentCard, type SellerVerification, type SellerVerifier
} from "@trusted-checkout/shared";
import { normaliseBadge, type BadgeChecker } from "./index.js";

/**
 * REAL seller verification against the hosted Agent Registry (GET /v1/check-badge via
 * HostedBadgeChecker). A seller is verified only if its badge resolves to an Active CIS-8004
 * agent in the trusted registry whose Agent Card hash matches the on-chain hash.
 * No fallback: no badge, or an unreachable API, means not verified.
 */
export class HostedRegistryVerifier implements SellerVerifier {
  readonly mode = "REAL" as const;

  constructor(
    private checker: BadgeChecker,
    private opts: { trustedRegistry?: string; network?: string } = {}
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
    const verified = ref.valid && active && ref.cardHashMatches;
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
}

/** sha256 of the canonical JSON of the card we were given (our own hash, not the on-chain metadata hash). */
function cardHashOf(card: AgentCard | undefined | null): string | null {
  if (!card) return null;
  try { return hashCanonical(card); } catch { return null; }
}
