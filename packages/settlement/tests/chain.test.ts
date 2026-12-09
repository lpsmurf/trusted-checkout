import { describe, expect, it, vi } from "vitest";
import { TransactionHash } from "@concordium/web-sdk";
import { ConcordiumDataAnchor, SimulatedAnchor, anchorBytes, checkAnchorReadBack, makeAnchorFromEnv, verifyTransaction, waitForVerification } from "../src/index.js";

const TX = "b".repeat(64);
const HEAD = "c".repeat(64);
const BLOCK = "d".repeat(64);
const hex = (s: string) => Buffer.from(s, "utf8").toString("hex");

const finalized = (summary: unknown) => ({ status: "finalized", outcome: { blockHash: BLOCK, summary } }) as any;
const acct = (rest: Record<string, unknown>) => ({ type: "accountTransaction", index: 0n, energyCost: 1n, hash: TX, cost: 10n, sender: "s", ...rest });
const dataTx = (data: string) => finalized(acct({ transactionType: "registerData", dataRegistered: { tag: "DataRegistered", data } }));
const reader = (status: any) => ({ getBlockItemStatus: vi.fn(async () => status) });

describe("verifyTransaction", () => {
  it("finalized + successful", async () => {
    const c = reader(finalized(acct({ transactionType: "tokenUpdate", events: [] })));
    const v = await verifyTransaction(c, TX);
    expect(v).toMatchObject({ finalized: true, success: true, summaryType: "tokenUpdate", blockHash: BLOCK });
    expect(TransactionHash.toHexString(c.getBlockItemStatus.mock.calls[0][0] as any)).toBe(TX);
  });
  it("finalized but failed", async () => {
    const v = await verifyTransaction(reader(finalized(acct({ transactionType: "failed", failedTransactionType: "update", rejectReason: { tag: "OutOfEnergy" } }))), TX);
    expect(v).toMatchObject({ finalized: true, success: false, summaryType: "failed" });
    expect(v.detail).toEqual({ failedTransactionType: "update", rejectReason: { tag: "OutOfEnergy" } });
  });
  it("committed is not finalized", async () => {
    expect(await verifyTransaction(reader({ status: "committed", outcomes: [{}] }), TX)).toMatchObject({ finalized: false, success: false, status: "committed" });
    expect(await verifyTransaction(reader({ status: "received" }), TX)).toMatchObject({ finalized: false, success: false });
  });
  it("unknown summary is not a success", async () => {
    expect(await verifyTransaction(reader(finalized(null)), TX)).toMatchObject({ finalized: true, success: false, summaryType: "unknown" });
  });
  it("rejects a malformed hash without calling the node", async () => {
    const c = reader(null);
    expect((await verifyTransaction(c, "xyz")).success).toBe(false);
    expect(c.getBlockItemStatus).not.toHaveBeenCalled();
  });
  it("waitForVerification polls until finalized", async () => {
    const c = { getBlockItemStatus: vi.fn().mockResolvedValueOnce({ status: "received" }).mockRejectedValueOnce(new Error("UNAVAILABLE")).mockResolvedValue(dataTx("00")) };
    const v = await waitForVerification(c, TX, { attempts: 5, delayMs: 1, sleep: async () => {} });
    expect(v.finalized).toBe(true);
    expect(c.getBlockItemStatus).toHaveBeenCalledTimes(3);
  });
});

describe("anchor read-back", () => {
  const bytes = anchorBytes(HEAD);
  it("encodes TC1:<head> only", () => expect(Buffer.from(bytes).toString("utf8")).toBe(`TC1:${HEAD}`));
  it("refuses anything that is not a sha256 hex head", () => {
    expect(() => anchorBytes("alice@example.com")).toThrow();
    expect(() => anchorBytes(HEAD.toUpperCase())).toThrow();
  });
  it("verifies matching registerData", () => expect(checkAnchorReadBack(dataTx(hex(`TC1:${HEAD}`)), bytes).verified).toBe(true));
  it("rejects a data mismatch", () => {
    const r = checkAnchorReadBack(dataTx(hex(`TC1:${"e".repeat(64)}`)), bytes);
    expect(r.verified).toBe(false);
    expect(r.reason).toMatch(/!= expected/);
  });
  it("rejects a failed tx", () => expect(checkAnchorReadBack(finalized(acct({ transactionType: "failed", rejectReason: {} })), bytes).verified).toBe(false));
  it("rejects a non-finalized tx", () => expect(checkAnchorReadBack({ status: "committed", outcomes: [] } as any, bytes).reason).toBe("not finalized"));
  it("rejects another transaction type", () => expect(checkAnchorReadBack(finalized(acct({ transactionType: "transfer" })), bytes).verified).toBe(false));
});

describe("ConcordiumDataAnchor with a fake client", () => {
  const signer = { address: { address: "3kBx2h5Y2veb4hZgAJWPrr8RyQESKm5TjzF3ti1QQ4VSYLwK1G" } as any, signer: {} as any };
  const mkClient = (status: any) => ({
    getNextAccountNonce: vi.fn(async () => ({ nonce: 7n, allFinal: true })),
    sendAccountTransaction: vi.fn(async () => TransactionHash.fromHexString(TX)),
    waitForTransactionFinalization: vi.fn(async () => ({}) as any),
    getBlockItemStatus: vi.fn(async () => status)
  });
  const run = async (status: any) => {
    const client = mkClient(status);
    const sign = vi.fn(async () => ({}) as any);
    const r = await new ConcordiumDataAnchor({ client: client as any, signer, sign, sleep: async () => {} }).anchor(HEAD, "p-1");
    return { r, client, sign };
  };
  it("sends RegisterData with the head bytes and verifies the read-back", async () => {
    const { r, client } = await run(dataTx(hex(`TC1:${HEAD}`)));
    const tx: any = client.sendAccountTransaction.mock.calls[0][0];
    expect(tx.type).toBe(21);
    expect(Buffer.from(tx.payload.data.data).toString("utf8")).toBe(`TC1:${HEAD}`);
    expect(tx.header.nonce).toBe(7n);
    expect(r).toMatchObject({ mode: "REAL", chainHead: HEAD, txHash: TX, explorerUrl: `https://ccdexplorer.io/testnet/transaction/${TX}`, verifiedOnChain: true });
  });
  it("retries transient node errors before sending, and sends once", async () => {
    const client = mkClient(dataTx(hex(`TC1:${HEAD}`)));
    let fails = 2;
    client.getNextAccountNonce = vi.fn(async () => { if (fails-- > 0) throw Object.assign(new Error("Received HTTP status code 502"), { code: "UNAVAILABLE" }); return { nonce: 7n, allFinal: true }; });
    const r = await new ConcordiumDataAnchor({ client: client as any, signer, sign: vi.fn(async () => ({}) as any), sleep: async () => {} }).anchor(HEAD, "p-1");
    expect(client.getNextAccountNonce).toHaveBeenCalledTimes(3);
    expect(client.sendAccountTransaction).toHaveBeenCalledTimes(1);
    expect(r.verifiedOnChain).toBe(true);
  });
  it("does not retry non-transient errors", async () => {
    const client = mkClient(dataTx(hex(`TC1:${HEAD}`)));
    client.getNextAccountNonce = vi.fn(async () => { throw new Error("account does not exist"); });
    await expect(new ConcordiumDataAnchor({ client: client as any, signer, sign: vi.fn(async () => ({}) as any), sleep: async () => {} }).anchor(HEAD, "p-1")).rejects.toThrow("account does not exist");
    expect(client.getNextAccountNonce).toHaveBeenCalledTimes(1);
  });
  it("is not verified when the chain holds other data", async () => {
    expect((await run(dataTx(hex("TC1:other")))).r.verifiedOnChain).toBe(false);
  });
  it("is not verified when the tx failed", async () => {
    expect((await run(finalized(acct({ transactionType: "failed", rejectReason: {} })))).r.verifiedOnChain).toBe(false);
  });
  it("is not verified when the tx never finalizes", async () => {
    const { r } = await run({ status: "committed", outcomes: [{}] });
    expect(r.verifiedOnChain).toBe(false);
    expect(r.txHash).toBe(TX);
  });
});

describe("SimulatedAnchor / makeAnchorFromEnv", () => {
  it("is simulated and never verified", async () => {
    expect(await new SimulatedAnchor().anchor(HEAD, "p")).toEqual({ mode: "SIMULATED", chainHead: HEAD, txHash: null, explorerUrl: null, verifiedOnChain: false, network: "simulated" });
  });
  it("falls back with a reason", () => {
    expect(makeAnchorFromEnv({}).anchor.mode).toBe("SIMULATED");
    expect(makeAnchorFromEnv({ ANCHOR_MODE: "real" }).why).toMatch(/no ANCHOR_WALLET/);
    const bad = makeAnchorFromEnv({ ANCHOR_MODE: "real", ANCHOR_WALLET: "/nonexistent.export" });
    expect(bad.anchor.mode).toBe("SIMULATED");
    expect(bad.why).toMatch(/could not load anchor signer from ANCHOR_WALLET/);
  });
});

describe("withTxHeader / grpcTxHeaderReader", () => {
  const AGENT = "3kBx2h5Y2veb4hZgAJWPrr8RyQESKm5TjzF3ti1QQ4VSYLwK1G";
  it("adds sender + nonce from the tx's block item, matched by hash", async () => {
    const { AccountAddress } = await import("@concordium/web-sdk");
    const { grpcTxHeaderReader, withTxHeader } = await import("../src/index.js");
    const item = (hash: string, nonce: bigint) => ({
      hash: { value: Buffer.from(hash, "hex") },
      blockItem: { oneofKind: "accountTransactionV1", accountTransactionV1: { header: { sender: { value: AccountAddress.toBuffer(AccountAddress.fromBase58(AGENT)) }, sequenceNumber: { value: nonce } } } }
    });
    const getBlockItems = vi.fn(() => ({ responses: (async function* () { yield item("e".repeat(64), 3n); yield item(TX, 9n); })() }));
    const read = grpcTxHeaderReader({ client: { getBlockItems } } as any);
    const v = await withTxHeader({ finalized: true, success: true, blockHash: BLOCK }, TX, read);
    expect(v.header).toEqual({ sender: AGENT, nonce: "9" });
    expect(Buffer.from(getBlockItems.mock.calls[0][0].blockHashInput.given.value).toString("hex")).toBe(BLOCK);
  });
  it("leaves the header absent when the read fails or the tx is not finalized", async () => {
    const { withTxHeader } = await import("../src/index.js");
    expect((await withTxHeader({ finalized: true, success: true, blockHash: BLOCK }, TX, async () => { throw new Error("UNAVAILABLE"); })).header).toBeUndefined();
    const read = vi.fn();
    expect((await withTxHeader({ finalized: false, success: false }, TX, read)).header).toBeUndefined();
    expect(read).not.toHaveBeenCalled();
  });
});
