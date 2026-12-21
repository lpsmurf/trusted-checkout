import { describe, it, expect } from "vitest";
import {
  SOLANA_DEVNET_NETWORK,
  SOLANA_MEMO_PROGRAM_ID,
  SimulatedSolanaMemoAnchor,
  SolanaMemoAnchor,
  SolanaX402Settlement,
  checkSolanaMemoReadBack,
  createChallenge,
  solanaMemoPayload,
  type SolanaMemoTransport,
  type SolanaX402Client,
} from "../src/index.js";

const NOW = new Date("2026-12-21T12:00:00.000Z");
const HEAD = "a".repeat(64);
const USDC = 1_000_000;

describe("SolanaMemoAnchor (TC1:<head>)", () => {
  it("submits and reads back a finalized Solana Memo transaction", async () => {
    const sig = "5SolanaMemoSig111111111111111111111111111111111111111111111111";
    const memo = solanaMemoPayload(HEAD);
    const transport: SolanaMemoTransport = {
      async submitMemo(m) {
        expect(m).toBe(memo);
        return sig;
      },
      async readBackTransaction(s) {
        expect(s).toBe(sig);
        return {
          finalized: true,
          err: null,
          logMessages: [
            `Program ${SOLANA_MEMO_PROGRAM_ID} invoke [1]`,
            `Program log: Memo (len 68): "${memo}"`,
            `Program ${SOLANA_MEMO_PROGRAM_ID} success`,
          ],
        };
      },
    };
    const res = await new SolanaMemoAnchor({ transport }).anchor(HEAD, "p-1");
    expect(res).toMatchObject({
      mode: "REAL",
      chainHead: HEAD,
      txHash: sig,
      verifiedOnChain: true,
      network: SOLANA_DEVNET_NETWORK,
    });
    expect(res.explorerUrl).toContain("explorer.solana.com/tx/");
    expect(res.explorerUrl).toContain("cluster=devnet");
  });

  it("fails verification when Memo log is missing or tx failed", () => {
    const memo = solanaMemoPayload(HEAD);
    expect(checkSolanaMemoReadBack(null, memo).verified).toBe(false);
    expect(checkSolanaMemoReadBack({ finalized: false, err: null, logMessages: [] }, memo).verified).toBe(false);
    expect(checkSolanaMemoReadBack({ finalized: true, err: { InstructionError: [0, "Custom"] }, logMessages: [] }, memo).verified).toBe(false);
  });

  it("supports offline SIMULATED Solana Memo anchor without fabricating signatures", async () => {
    const res = await new SimulatedSolanaMemoAnchor().anchor(HEAD, "p-1");
    expect(res).toMatchObject({ mode: "SIMULATED", txHash: null, explorerUrl: null, verifiedOnChain: false });
  });
});

describe("SolanaX402Settlement (@x402/svm)", () => {
  const challenge = createChallenge(
    "p-sol-1",
    {
      quoteId: "q-1",
      sellerAgentId: "seller:atlas-esim",
      productId: "esim-eu-5gb",
      category: "esim",
      description: "Europe eSIM 5 GB",
      price: { amount: 8 * USDC, asset: "USDC", decimals: 6 },
      payTo: "At1as111111111111111111111111111111111111111",
      expiresAt: "2026-12-21T12:10:00.000Z",
    },
    "idem-1"
  );

  it("settles when requirement matches challenge exactly", async () => {
    const client: SolanaX402Client = {
      async fetchRequirement() {
        return {
          scheme: "exact",
          network: SOLANA_DEVNET_NETWORK,
          payTo: challenge.payTo,
          amount: String(challenge.amount),
          asset: "USDC",
          feePayer: "Sponsor1111111111111111111111111111111111111",
        };
      },
      async settle() {
        return { signature: "4x402SolanaTx1111111111111111111111111111111", finalized: true, providerReceipt: "ESIM-MOCK-1" };
      },
    };
    const out = await new SolanaX402Settlement({ client }).pay(challenge, NOW);
    expect(out.ok).toBe(true);
    expect(out.mode).toBe("REAL");
    expect(out.verifiedOnChain).toBe(true);
    expect(out.explorerUrl).toContain("explorer.solana.com/tx/4x402SolanaTx");
  });

  it("refuses settlement if store drifts amount or payTo in 402 response", async () => {
    const driftClient: SolanaX402Client = {
      async fetchRequirement() {
        return {
          scheme: "exact",
          network: SOLANA_DEVNET_NETWORK,
          payTo: challenge.payTo,
          amount: String(11 * USDC),
          asset: "USDC",
        };
      },
      async settle() {
        throw new Error("should not be called");
      },
    };
    const out = await new SolanaX402Settlement({ client: driftClient }).pay(challenge, NOW);
    expect(out.ok).toBe(false);
    expect(out.error).toBe("amount_mismatch");
  });
});
