export type Category = "gift_card" | "topup" | "esim";

export interface Product {
  id: string;
  category: Category;
  name: string;
  /** Human price in asset units, decimal string, e.g. "8.00" */
  price: string;
  stock: number;
}

export type ReasonCode =
  | "badge_missing"
  | "badge_invalid"
  | "untrusted_registry"
  | "agent_inactive"
  | "card_hash_mismatch"
  | "eligibility_missing"
  | "eligibility_expired"
  | "grant_stale"
  | "proof_invalid"
  | "challenge_unknown"
  | "owner_mismatch"
  | "payer_mismatch"
  | "spend_cap_exceeded"
  | "out_of_stock"
  | "unknown_product"
  | "payment_invalid"
  | "payment_replay"
  | "duplicate_payment"
  | "payment_unavailable";

export interface AgentRef {
  badge: string;
  network: string;
  tokenId: number | null;
  ownerAccount: string | null;
  status: string | null;
  agentUri: string | null;
  /** SHA-256 (hex) of the Agent Card recorded on chain, when the registry reports it. */
  metadataHash?: string | null;
  cardHashMatches: boolean;
  badgePresent: boolean;
  valid: boolean;
  issues: string[];
}

export interface EligibilityGrant {
  id: string;
  badge: string;
  statement: string;
  presentationHash: string;
  challenge: string;
  createdAt: number;
  expiresAt: number;
  /** Account that pays for this agent; null means the badge owner account. */
  agentWallet?: string | null;
}

export type Decision = "allowed" | "refused";

export interface SpendLogEntry {
  id?: number;
  badge: string;
  orderId: string | null;
  productId: string | null;
  decision: Decision;
  reason: ReasonCode | null;
  amount: string | null;
  asset: string | null;
  txHash: string | null;
  proofHash: string | null;
  ts: number;
}

export class Refusal extends Error {
  constructor(public reason: ReasonCode, public status = 403, message?: string) {
    super(message ?? reason);
  }
}
