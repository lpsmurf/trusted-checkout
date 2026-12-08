import { readFileSync } from "node:fs";
import {
  AccountAddress, AccountTransactionType, CcdAmount, ContractAddress, Energy, Parameter, ReceiveName,
  TransactionExpiry, buildAccountSigner, parseWallet, signTransaction, type AccountSigner, type AccountTransaction
} from "@concordium/web-sdk";
import { ConcordiumGRPCNodeClient, credentials } from "@concordium/web-sdk/nodejs";

export interface Owner { address: AccountAddress.Type; signer: AccountSigner }

/** Owner keys from a Concordium Browser Wallet export file, or ACCOUNT + PRIVATE_KEY hex. */
export function loadOwner(opts: { walletPath?: string; address?: string; privateKey?: string }): Owner {
  if (opts.walletPath) {
    const w = parseWallet(readFileSync(opts.walletPath, "utf8"));
    return { address: AccountAddress.fromBase58(w.value.address), signer: buildAccountSigner(w) };
  }
  if (!opts.address || !opts.privateKey) throw new Error("Need a wallet export path, or address + private key");
  return { address: AccountAddress.fromBase58(opts.address), signer: buildAccountSigner(opts.privateKey) };
}

export function grpcClient(nodeUrl = "grpc.testnet.concordium.com:20000") {
  const [host, port] = nodeUrl.split(":");
  return new ConcordiumGRPCNodeClient(host, Number(port ?? 20000), credentials.createSsl());
}

/** Signs and submits a sign-ready payload from the MCP build_* tools; waits for finalization. */
export async function submitContractUpdate(
  client: ConcordiumGRPCNodeClient,
  owner: Owner,
  built: { contract_address: { index: number; subindex: number }; receive_name: string; parameter_hex: string; suggested_energy?: number }
) {
  const nonce = await client.getNextAccountNonce(owner.address);
  const tx: AccountTransaction = {
    header: { sender: owner.address, nonce: nonce.nonce, expiry: TransactionExpiry.futureMinutes(5) },
    type: AccountTransactionType.Update,
    payload: {
      amount: CcdAmount.zero(),
      address: ContractAddress.create(built.contract_address.index, built.contract_address.subindex),
      receiveName: ReceiveName.fromString(built.receive_name),
      message: Parameter.fromHexString(built.parameter_hex),
      maxContractExecutionEnergy: Energy.create(built.suggested_energy ?? 30000)
    }
  };
  const signature = await signTransaction(tx, owner.signer);
  const hash = await client.sendAccountTransaction(tx, signature);
  const outcome = await client.waitForTransactionFinalization(hash);
  const summary: any = outcome.summary;
  if (summary?.transactionType === "failed" || summary?.rejectReason) {
    throw new Error(`transaction ${hash} rejected: ${JSON.stringify(summary.rejectReason ?? summary)}`);
  }
  return { txHash: hash.toString?.() ?? String(hash), outcome };
}
