import { generateKeyPairSync, sign as cryptoSign } from "node:crypto";
import { describe, it, expect } from "vitest";
import {
  demoMandate,
  encodeBase58,
  verifyMandateRevocation,
  verifyMandateSignature,
} from "../../mandates/src/index.js";
import {
  APPROVAL_MEMO_PREFIX,
  InMemoryApprovalStore,
  buildApprovalActionGet,
  connectSolanaWallet,
  filterSolanaWallets,
  handleApprovalActionPost,
  signMandateWithWallet,
  signRevocationWithWallet,
  type PendingApproval,
  type WalletStandardProvider,
} from "../src/index.js";

const NOW = new Date("2026-12-18T12:00:00.000Z");
const USDC = 1_000_000;

function makeMockWallet(name: string): { provider: WalletStandardProvider; pubBase58: string } {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const pubDer = publicKey.export({ format: "der", type: "spki" });
  const pubBytes = Uint8Array.from(pubDer.subarray(pubDer.length - 32));
  const pubBase58 = encodeBase58(pubBytes);
  const account = { address: pubBase58, publicKey: pubBytes, chains: ["solana:devnet"] };

  const provider: WalletStandardProvider = {
    name,
    accounts: [account],
    features: {
      "standard:connect": {
        async connect() {
          return { accounts: [account] };
        },
      },
      "standard:disconnect": {
        async disconnect() {},
      },
      "solana:signMessage": {
        async signMessage(...inputs) {
          return inputs.map(({ message }) => ({
            signedMessage: message,
            signature: Uint8Array.from(cryptoSign(null, Buffer.from(message), privateKey)),
          }));
        },
      },
    },
  };
  return { provider, pubBase58 };
}

describe("Wallet Standard connector (Phantom / Solflare)", () => {
  it("filters, connects, signs mandates, and signs revocations", async () => {
    const phantom = makeMockWallet("Phantom");
    const solflare = makeMockWallet("Solflare");
    const nonSolana: WalletStandardProvider = { name: "Other", accounts: [], features: {} };

    const supported = filterSolanaWallets([phantom.provider, nonSolana, solflare.provider]);
    expect(supported.map((w) => w.name)).toEqual(["Phantom", "Solflare"]);

    const wallet = await connectSolanaWallet(phantom.provider);
    expect(wallet.walletName).toBe("Phantom");
    expect(wallet.publicKeyBase58).toBe(phantom.pubBase58);

    const mandate = demoMandate(NOW, { asset: "USDC", decimals: 6 });
    const signed = await signMandateWithWallet(wallet, mandate, NOW);
    expect(signed.chain).toBe("solana");
    expect(signed.principalRef).toBe(`solana:${phantom.pubBase58}`);
    expect(verifyMandateSignature(signed)).toEqual({ ok: true });

    const rev = await signRevocationWithWallet(wallet, signed, NOW);
    expect(verifyMandateRevocation(signed, rev)).toEqual({ ok: true });
  });
});

describe("Solana Actions / Blinks human approval handler", () => {
  const challengeHash = "c".repeat(64);
  const principalPubkey = "Phant0mOwner1111111111111111111111111111111";

  const makeApproval = (over: Partial<PendingApproval> = {}): PendingApproval => ({
    approvalId: "appr-1",
    purchaseId: "p-18",
    challengeHash,
    principalPubkey,
    sellerName: "Atlas eSIM",
    sellerAgentId: "seller:atlas-esim",
    sellerVerified: true,
    amount: 18 * USDC,
    asset: "USDC",
    decimals: 6,
    remainingBudgetAfter: 32 * USDC,
    expiresAt: "2026-12-18T12:10:00.000Z",
    status: "pending",
    ...over,
  });

  it("renders valid Solana Actions v2 GET metadata and disables when expired", () => {
    const a = makeApproval();
    const res = buildApprovalActionGet(a, NOW, { baseUrl: "https://trusted-checkout-store.vercel.app" });
    expect(res.type).toBe("action");
    expect(res.title).toContain("18.00 USDC");
    expect(res.description).toContain("Verified seller");
    expect(res.description).toContain("32.00 USDC");
    expect(res.links?.actions).toHaveLength(2);

    const expired = buildApprovalActionGet(a, new Date("2026-12-18T12:15:00.000Z"), {
      baseUrl: "https://trusted-checkout-store.vercel.app",
    });
    expect(expired.disabled).toBe(true);
    expect(expired.error?.message).toContain("expired");
  });

  it("enforces principal match, expiry, single-use approval, and rejection", async () => {
    const store = new InMemoryApprovalStore();
    store.set(makeApproval());

    // Wrong wallet -> 403
    const wrong = await handleApprovalActionPost(
      store,
      "appr-1",
      { account: "WrongWallet11111111111111111111111111111111", decision: "approve" },
      NOW,
      async () => "BASE64_TX"
    );
    expect(wrong.httpStatus).toBe(403);

    // Valid principal -> 200 + Memo bound to challengeHash
    const ok = await handleApprovalActionPost(
      store,
      "appr-1",
      { account: principalPubkey, decision: "approve" },
      NOW,
      async ({ memo }) => `TX:${memo}`
    );
    expect(ok.httpStatus).toBe(200);
    expect(ok.body).toMatchObject({
      type: "transaction",
      status: "approved",
      memo: `${APPROVAL_MEMO_PREFIX}${challengeHash}`,
      transaction: `TX:${APPROVAL_MEMO_PREFIX}${challengeHash}`,
    });

    // Replay -> 409
    const replay = await handleApprovalActionPost(
      store,
      "appr-1",
      { account: principalPubkey, decision: "approve" },
      NOW,
      async () => "BASE64_TX"
    );
    expect(replay.httpStatus).toBe(409);

    // Rejection flow
    store.set(makeApproval({ approvalId: "appr-2" }));
    const rej = await handleApprovalActionPost(
      store,
      "appr-2",
      { account: principalPubkey, decision: "reject" },
      NOW,
      async () => "BASE64_TX"
    );
    expect(rej.httpStatus).toBe(200);
    expect(rej.body).toMatchObject({ type: "completed", status: "rejected" });

    // Expired quote -> 410
    store.set(makeApproval({ approvalId: "appr-3" }));
    const exp = await handleApprovalActionPost(
      store,
      "appr-3",
      { account: principalPubkey, decision: "approve" },
      new Date("2026-12-18T12:15:00.000Z"),
      async () => "BASE64_TX"
    );
    expect(exp.httpStatus).toBe(410);
  });
});
