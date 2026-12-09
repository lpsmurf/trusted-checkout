/**
 * Reads a transaction back from Concordium testnet and prints whether it is finalized and successful.
 *
 *   tsx scripts/verify-tx.ts <txHash>      (CONCORDIUM_NODE_URL overrides the node)
 */
import { grpcClient, verifyTransaction } from "@trusted-checkout/settlement";
import { ccdExplorerTx } from "@trusted-checkout/shared";

const txHash = process.argv[2];
if (!txHash || !/^[0-9a-fA-F]{64}$/.test(txHash)) {
  console.error("usage: tsx scripts/verify-tx.ts <64-hex txHash>");
  process.exit(1);
}
try {
  const v = await verifyTransaction(grpcClient(process.env.CONCORDIUM_NODE_URL), txHash);
  console.log(JSON.stringify({ txHash, explorer: ccdExplorerTx(txHash.toLowerCase()), ...v }, null, 2));
  process.exit(v.finalized && v.success ? 0 : 3);
} catch (e) {
  console.error(`read-back failed: ${(e as Error).message}`);
  process.exit(1);
}
