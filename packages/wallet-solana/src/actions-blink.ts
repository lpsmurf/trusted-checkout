import { formatMoney } from "@trusted-checkout/policy-engine";

/** Solana Devnet CAIP-2 chain identifier for Solana Actions v2 headers. */
export const SOLANA_DEVNET_CAIP2 = "solana:EtWTRABZaYq6iMfeYKouRu166VU2xqa1";

/** Memo prefix for on-chain human approval of an escalated checkout challenge. */
export const APPROVAL_MEMO_PREFIX = "TC1-APPROVE:";

export const SOLANA_ACTIONS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET,POST,PUT,OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, Content-Encoding, Accept-Encoding, X-Accept-Action-Version, X-Accept-Blockchain-Ids",
  "X-Action-Version": "2.2",
  "X-Blockchain-Ids": SOLANA_DEVNET_CAIP2,
};

export type ApprovalStatus = "pending" | "approved" | "rejected" | "expired";

export interface PendingApproval {
  approvalId: string;
  purchaseId: string;
  challengeHash: string;
  /** Base58 Solana public key of the mandate principal (without "solana:" prefix). */
  principalPubkey: string;
  sellerName: string;
  sellerAgentId: string;
  sellerVerified: boolean;
  /** Integer minor units */
  amount: number;
  asset: string;
  decimals: number;
  remainingBudgetAfter: number;
  /** ISO 8601 quote expiry */
  expiresAt: string;
  status: ApprovalStatus;
}

export interface ApprovalStore {
  get(approvalId: string): PendingApproval | undefined;
  set(approval: PendingApproval): void;
}

export class InMemoryApprovalStore implements ApprovalStore {
  private readonly items = new Map<string, PendingApproval>();
  get(approvalId: string): PendingApproval | undefined {
    const a = this.items.get(approvalId);
    return a ? { ...a } : undefined;
  }
  set(approval: PendingApproval): void {
    this.items.set(approval.approvalId, { ...approval });
  }
}

export interface SolanaActionGetResponse {
  type: "action";
  icon: string;
  title: string;
  description: string;
  label: string;
  disabled?: boolean;
  error?: { message: string };
  links?: {
    actions: {
      type: "transaction" | "post";
      label: string;
      href: string;
    }[];
  };
}

export interface ActionPostResult {
  httpStatus: number;
  body:
    | { type: "transaction"; transaction: string; message: string; memo: string; approvalId: string; status: "approved" }
    | { type: "completed"; message: string; approvalId: string; status: "rejected" }
    | { error: string; code: string; message: string };
}

export type ApprovalTxBuilder = (params: {
  account: string;
  memo: string;
  approval: PendingApproval;
}) => Promise<string>;

/**
 * Builds the Solana Actions v2 GET metadata rendered natively by Phantom and Solflare Blinks.
 * Never includes PII; only seller verification, formatted amount, remaining budget, and expiry.
 */
export function buildApprovalActionGet(
  approval: PendingApproval,
  now: Date,
  opts: { baseUrl: string; iconUrl?: string }
): SolanaActionGetResponse {
  const base = opts.baseUrl.replace(/\/+$/, "");
  const icon = opts.iconUrl ?? `${base}/icon.png`;
  const priceText = formatMoney(approval.amount, approval.decimals, approval.asset);
  const remText = formatMoney(approval.remainingBudgetAfter, approval.decimals, approval.asset);
  const expired = Number.isNaN(Date.parse(approval.expiresAt)) || Date.parse(approval.expiresAt) <= now.getTime();
  const badgeLabel = approval.sellerVerified ? "Verified seller" : "UNVERIFIED seller";

  const title = `Approve Agent Checkout: ${priceText}`;
  const description = `${approval.sellerName} (${badgeLabel}) · Remaining mandate budget after spend: ${remText} · Quote expires ${approval.expiresAt}`;

  if (expired || approval.status === "expired") {
    return {
      type: "action",
      icon,
      title,
      description,
      label: "Expired",
      disabled: true,
      error: { message: "Quote expired before approval." },
    };
  }
  if (approval.status !== "pending") {
    return {
      type: "action",
      icon,
      title,
      description,
      label: approval.status === "approved" ? "Already approved" : "Rejected",
      disabled: true,
    };
  }

  const hrefBase = `${base}/api/actions/approve/${encodeURIComponent(approval.approvalId)}`;
  return {
    type: "action",
    icon,
    title,
    description,
    label: `Approve ${priceText}`,
    links: {
      actions: [
        { type: "transaction", label: `Approve ${priceText}`, href: `${hrefBase}?decision=approve` },
        { type: "post", label: "Reject", href: `${hrefBase}?decision=reject` },
      ],
    },
  };
}

/**
 * Handles Solana Actions v2 POST for one-tap human approval or rejection in Phantom/Solflare.
 * Enforces principal pubkey matching and quote expiry before issuing a signable Memo approval tx.
 */
export async function handleApprovalActionPost(
  store: ApprovalStore,
  approvalId: string,
  req: { account: string; decision?: "approve" | "reject" },
  now: Date,
  buildTransaction: ApprovalTxBuilder
): Promise<ActionPostResult> {
  const approval = store.get(approvalId);
  if (!approval) {
    return { httpStatus: 404, body: { error: "not_found", code: "APPROVAL_NOT_FOUND", message: `Unknown approval ${approvalId}` } };
  }
  if (approval.status !== "pending") {
    return {
      httpStatus: 409,
      body: { error: "conflict", code: "APPROVAL_ALREADY_DECIDED", message: `Approval ${approvalId} is already ${approval.status}` },
    };
  }
  const exp = Date.parse(approval.expiresAt);
  if (Number.isNaN(exp) || exp <= now.getTime()) {
    store.set({ ...approval, status: "expired" });
    return { httpStatus: 410, body: { error: "gone", code: "QUOTE_EXPIRED", message: "Quote expired before human approval" } };
  }
  if (!req.account || req.account !== approval.principalPubkey) {
    return {
      httpStatus: 403,
      body: { error: "forbidden", code: "PRINCIPAL_MISMATCH", message: "Connected wallet does not match mandate principal" },
    };
  }

  const decision = req.decision ?? "approve";
  if (decision === "reject") {
    store.set({ ...approval, status: "rejected" });
    return {
      httpStatus: 200,
      body: { type: "completed", message: "Agent checkout rejected by principal.", approvalId, status: "rejected" },
    };
  }

  const memo = `${APPROVAL_MEMO_PREFIX}${approval.challengeHash}`;
  const transaction = await buildTransaction({ account: req.account, memo, approval });
  store.set({ ...approval, status: "approved" });
  return {
    httpStatus: 200,
    body: {
      type: "transaction",
      transaction,
      memo,
      approvalId,
      status: "approved",
      message: `Approved ${formatMoney(approval.amount, approval.decimals, approval.asset)} to ${approval.sellerName}`,
    },
  };
}
