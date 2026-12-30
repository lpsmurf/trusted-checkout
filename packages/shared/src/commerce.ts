/**
 * Shared contracts for the v2 flow (mandate → trust router → policy firewall →
 * settlement → delivery → audit chain → Accountability Passport).
 * Money is ALWAYS an integer count of minor units (cents for USD-like assets,
 * micro-units for 6-decimal PLTs). Never floats.
 */

/** Whether an integration actually touched a chain testnet/devnet or was simulated locally. */
export type IntegrationMode = "REAL" | "SIMULATED";

export type ChainId = "concordium" | "solana";

export type PrincipalVerificationMethod = "concordium-id-zk" | "solana-attestation" | "eudi-sd-jwt" | "none";

export interface MandateSignature {
  algorithm: "ed25519";
  /** hex (32-byte raw Ed25519 pubkey) or base58 Solana pubkey */
  publicKey: string;
  /** hex or base58 64-byte Ed25519 signature over the canonical mandate signing message */
  signature: string;
  /** ISO 8601 */
  signedAt: string;
}

export type MerchantCategory = "esim" | "airtime" | "gift_card" | "paid_api";

export interface Money {
  /** integer minor units, Number.isSafeInteger */
  amount: number;
  /** asset code, e.g. "EUR", "CCD", "USDR" */
  asset: string;
  /** decimals of the asset, e.g. 2 for EUR, 6 for CCD/USDR */
  decimals: number;
}

/** A2A / ERC-8004 style Agent Card (subset we validate). */
export interface AgentCard {
  protocolVersion: string;
  name: string;
  description: string;
  url: string;
  version: string;
  provider?: { organization: string; url: string };
  capabilities: { streaming?: boolean; extensions: { uri: string; [k: string]: unknown }[] };
  defaultInputModes: string[];
  defaultOutputModes: string[];
  skills: { id: string; name: string; description: string; tags?: string[] }[];
  registrations?: Record<string, unknown>[];
  /** Trusted Checkout extension: seller metadata. Present on seller cards. */
  "x-trusted-checkout"?: { role: "buyer" | "seller"; categories?: MerchantCategory[]; payTo?: string };
}

export interface Mandate {
  id: string;
  version: 1;
  /** target settlement chain; omitted defaults to "concordium" for v2 compatibility */
  chain?: ChainId;
  /** reference to the verified principal, never PII: e.g. "ccd-account:<addr>" or "solana:<pubkey>" */
  principalRef: string;
  /** result of the principal's eligibility verification (no attributes) */
  principalVerification: { method: PrincipalVerificationMethod; statement: string; proofHash: string | null; mode: IntegrationMode };
  buyerAgentId: string;
  asset: string;
  decimals: number;
  maxPerPurchase: number;     // minor units
  totalBudget: number;        // minor units
  allowedCategories: MerchantCategory[];
  requireVerifiedSeller: boolean;
  allowQuoteIncrease: boolean;
  humanApprovalAbove: number; // minor units
  issuedAt: string;           // ISO 8601
  expiresAt: string;          // ISO 8601
  revoked: boolean;
  /** optional cryptographic signature by the principal wallet (e.g. Phantom/Solflare Ed25519 signMessage) */
  signature?: MandateSignature;
}

export type PolicyCode =
  | "ALLOWED"
  | "MANDATE_INVALID"
  | "MANDATE_EXPIRED"
  | "MANDATE_REVOKED"
  | "CATEGORY_NOT_ALLOWED"
  | "OVER_PER_PURCHASE_LIMIT"
  | "OVER_TOTAL_BUDGET"
  | "SELLER_NOT_VERIFIED"
  | "QUOTE_INCREASED"
  | "QUOTE_EXPIRED"
  | "ASSET_MISMATCH"
  | "HUMAN_APPROVAL_REQUIRED"
  | "DUPLICATE_REQUEST";

export interface PolicyDecision {
  allowed: boolean;
  /** true when the request is not refused but needs a human approval first */
  escalate: boolean;
  code: PolicyCode;
  reason: string;
  policyVersion: string;
}

export interface SellerVerification {
  sellerAgentId: string;
  verified: boolean;
  mode: IntegrationMode;
  /** what was checked, e.g. "hosted check-badge: badge_valid" or "local registry fixture" */
  source: string;
  badge?: string | null;
  registry?: string | null;  // e.g. "ccd:4221332d34e1694168c2a0c0b3fd0f27/12802.0"
  cardHash?: string | null;
  issues: string[];
}

export interface Quote {
  quoteId: string;
  sellerAgentId: string;
  productId: string;
  category: MerchantCategory;
  description: string;
  price: Money;
  payTo: string;
  /** ISO 8601 */
  expiresAt: string;
}

export interface ProviderEvaluation {
  sellerAgentId: string;
  sellerName: string;
  verification: SellerVerification;
  originalQuote: Quote | null;
  finalQuote: Quote | null;
  decision: PolicyDecision;
  rejected: boolean;
  rejectionReason: string | null;
}

export interface RouteResult {
  considered: ProviderEvaluation[];
  selected: ProviderEvaluation | null;
  selectionReason: string;
}

export type PurchaseState =
  | "requested" | "approved" | "payment_pending" | "paid" | "delivered" | "completed"
  | "blocked" | "payment_failed" | "delivery_failed" | "refund_pending" | "refunded";

export interface SettlementResult {
  ok: boolean;
  mode: IntegrationMode;
  purchaseId: string;
  amount: Money;
  payTo: string;
  /** hex tx hash when REAL */
  txHash: string | null;
  explorerUrl: string | null;
  /** true only when the tx was read back from the chain and is finalized+successful */
  verifiedOnChain: boolean;
  error?: string;
}

export interface AuditEvent {
  eventId: string;
  purchaseId: string;
  type: string;
  /** ISO 8601 */
  timestamp: string;
  payload: Record<string, unknown>;
  prevHash: string;
  hash: string;
}

export interface AnchorResult {
  mode: IntegrationMode;
  chainHead: string;
  txHash: string | null;
  explorerUrl: string | null;
  verifiedOnChain: boolean;
  network: string;
}

/** Chain-agnostic audit-chain anchor interface (Concordium RegisterData, Solana Memo, or Simulated). */
export interface ChainAnchor {
  readonly mode: IntegrationMode;
  anchor(chainHead: string, purchaseId: string): Promise<AnchorResult>;
}

export interface AccountabilityPassport {
  passportVersion: 1;
  purchaseId: string;
  buyerAgentId: string;
  sellerAgentId: string | null;
  principalVerification: Mandate["principalVerification"];
  mandateHash: string;
  policyVersion: string;
  providersConsidered: { sellerAgentId: string; sellerName: string; verified: boolean; verificationMode: IntegrationMode; rejected: boolean; code: PolicyCode; reason: string | null }[];
  selectedProvider: string | null;
  originalQuote: Quote | null;
  finalQuote: Quote | null;
  payment: SettlementResult | null;
  deliveryEvidenceHash: string | null;
  finalState: PurchaseState;
  eventChainHead: string;
  eventCount: number;
  anchor: AnchorResult | null;
  generatedAt: string;
}

export interface ReputationOutcome {
  sellerAgentId: string;
  /** only outcomes backed by audit events count */
  kind: "delivered" | "blocked" | "refund" | "dispute" | "quote_drift" | "delivery_failed";
  amount?: number; // minor units, for paid volume
}

export interface ReputationScore {
  sellerAgentId: string;
  score: number; // 0..100 integer
  successfulDeliveries: number;
  blockedAttempts: number;
  refunds: number;
  disputes: number;
  quoteDriftEvents: number;
  deliveryFailures: number;
  paidVolume: number; // minor units
  explanation: string;
}

/** Injected clock so tests are deterministic. */
export type Clock = () => Date;

export const ccdExplorerTx = (hash: string, network: "testnet" | "mainnet" = "testnet") =>
  `https://ccdexplorer.io/${network}/transaction/${hash}`;

export const solanaExplorerTx = (signature: string, cluster: "devnet" | "testnet" | "mainnet-beta" = "devnet") =>
  cluster === "mainnet-beta"
    ? `https://explorer.solana.com/tx/${signature}`
    : `https://explorer.solana.com/tx/${signature}?cluster=${cluster}`;

/** Where audit events go. Implemented by audit-passport's AuditChain. */
export interface AuditSink {
  append(purchaseId: string, type: string, payload: Record<string, unknown>): AuditEvent;
}

/** Checks a seller agent against a registry. Policy code never decides "verified" itself. */
export interface SellerVerifier {
  readonly mode: IntegrationMode;
  verify(seller: { agentId: string; card: AgentCard; badge?: string | null }): Promise<SellerVerification>;
}

export interface PurchaseRequest {
  purchaseId: string;
  idempotencyKey: string;
  category: MerchantCategory;
  /** free-text hint, e.g. "Europe eSIM 5 GB" (never sent on chain) */
  want: string;
}

/** A seller agent the router can talk to. */
export interface SellerAgent {
  agentId: string;
  name: string;
  card: AgentCard;
  badge?: string | null;
  /** first quote */
  quote(req: PurchaseRequest, now: Date): Promise<Quote | null>;
  /** re-confirm the quote right before settlement (detects drift) */
  confirm(quote: Quote, now: Date): Promise<Quote>;
}
