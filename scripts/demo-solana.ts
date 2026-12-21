import { generateKeyPairSync } from "node:crypto";
import type { Quote, SellerVerification } from "@trusted-checkout/shared";
import { demoMandate, encodeBase58, mandateHash, signMandateWithEd25519, verifyMandateSignature } from "../packages/mandates/src/index.js";
import { SAS_PROGRAM_ID, SimulatedSolanaAttestationVerifier } from "../packages/identity/src/index.js";
import { AuditChain } from "../packages/audit-passport/src/chain.js";
import { evaluateAgentCheckout, verifyAnchorPayload, verifyPassportChain } from "../packages/wallet-sdk/src/index.js";
import {
  InMemoryApprovalStore,
  buildApprovalActionGet,
  handleApprovalActionPost,
} from "../packages/wallet-solana/src/index.js";
import { SimulatedSolanaMemoAnchor, createChallenge } from "../packages/settlement/src/index.js";

const NOW = new Date();
const USDC = 1_000_000;

async function main() {
  console.log("=== Trusted Checkout on Solana (Phantom/Solflare + SAS + Blinks + Memo) ===\n");

  // 1. Principal wallet (Phantom / Solflare Ed25519 keypair in offline demo)
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const pubDer = publicKey.export({ format: "der", type: "spki" });
  const privDer = privateKey.export({ format: "der", type: "pkcs8" });
  const pub32 = Uint8Array.from(pubDer.subarray(pubDer.length - 32));
  const seed32 = Uint8Array.from(privDer.subarray(privDer.length - 32));
  const walletPubkey = encodeBase58(pub32);

  // 2. Principal eligibility check via Solana Attestation Service (SAS)
  const sasVerifier = new SimulatedSolanaAttestationVerifier(new Set([walletPubkey]));
  const sas = await sasVerifier.verify(
    {
      walletPubkey,
      attestationPda: "SASAttestDemo111111111111111111111111111111",
      credentialPda: "SASCredDemo11111111111111111111111111111111",
      schemaPda: "SASSchemaDemo111111111111111111111111111111",
      expiresAt: new Date(NOW.getTime() + 24 * 3600 * 1000).toISOString(),
    },
    NOW
  );
  if (!sas.ok) throw new Error(`SAS verification failed: ${sas.reason}`);
  console.log(`1. SAS Principal Attestation (${sas.mode}, program ${SAS_PROGRAM_ID}): OK`);
  console.log(`   principalRef: ${sas.principalRef}`);
  console.log(`   proofHash:    ${sas.proofHash} (zero PII stored)\n`);

  // 3. Sign spending mandate with Ed25519 (Wallet Standard signMessage format)
  const mandate = signMandateWithEd25519(
    demoMandate(NOW, {
      id: "mandate-solana-demo-001",
      chain: "solana",
      asset: "USDC",
      decimals: 6,
      principalRef: sas.principalRef,
      principalVerification: {
        method: "solana-attestation",
        statement: sas.statement,
        proofHash: sas.proofHash,
        mode: sas.mode,
      },
      maxPerPurchase: 20 * USDC,
      totalBudget: 50 * USDC,
      humanApprovalAbove: 15 * USDC,
    }),
    seed32,
    pub32,
    NOW
  );
  const sigCheck = verifyMandateSignature(mandate);
  if (!sigCheck.ok) throw new Error(`Mandate signature invalid: ${sigCheck.reason}`);
  console.log(`2. Signed Solana Mandate (${mandate.id}): VERIFIED`);
  console.log(`   mandateHash:  ${mandateHash(mandate)}`);
  console.log(`   limits:       max 20 USDC/tx, 50 USDC total, human approval > 15 USDC\n`);

  const audit = new AuditChain({ clock: () => NOW });
  const expiresAt = new Date(NOW.getTime() + 10 * 60 * 1000).toISOString();
  const makeQuote = (sellerAgentId: string, amount: number): Quote => ({
    quoteId: `q-${sellerAgentId}`,
    sellerAgentId,
    productId: "esim-eu-5gb",
    category: "esim",
    description: "Europe eSIM 5 GB / 30 days",
    price: { amount, asset: "USDC", decimals: 6 },
    payTo: "At1as111111111111111111111111111111111111111",
    expiresAt,
  });

  // 4. Evaluate sellers through @trusted-checkout/wallet-sdk Guardrail
  const cheapSim = await evaluateAgentCheckout({
    purchaseId: "sol-p-1",
    idempotencyKey: "sol-k-1",
    mandate,
    quote: makeQuote("seller:cheapsim", 5 * USDC),
    verification: {
      sellerAgentId: "seller:cheapsim",
      verified: false,
      mode: "SIMULATED",
      source: "local registry fixture",
      issues: ["no verified badge"],
    },
    spentSoFar: 0,
    now: NOW,
  });
  audit.append("sol-p-1", "policy.refused", { seller: "seller:cheapsim", code: cheapSim.code, verdict: cheapSim.verdict });

  const driftMobile = await evaluateAgentCheckout({
    purchaseId: "sol-p-1",
    idempotencyKey: "sol-k-2",
    mandate,
    originalQuote: makeQuote("seller:driftmobile", 7 * USDC),
    quote: makeQuote("seller:driftmobile", 11 * USDC),
    verification: { sellerAgentId: "seller:driftmobile", verified: true, mode: "SIMULATED", source: "fixture", issues: [] },
    spentSoFar: 0,
    now: NOW,
  });
  audit.append("sol-p-1", "policy.refused", { seller: "seller:driftmobile", code: driftMobile.code, verdict: driftMobile.verdict });

  const atlasVerified: SellerVerification = {
    sellerAgentId: "seller:atlas-esim",
    verified: true,
    mode: "SIMULATED",
    source: "fixture",
    issues: [],
  };
  const atlas8 = await evaluateAgentCheckout({
    purchaseId: "sol-p-1",
    idempotencyKey: "sol-k-3",
    mandate,
    quote: makeQuote("seller:atlas-esim", 8 * USDC),
    verification: atlasVerified,
    spentSoFar: 0,
    now: NOW,
  });
  audit.append("sol-p-1", "policy.allowed", { seller: "seller:atlas-esim", code: atlas8.code, amount: 8 * USDC, asset: "USDC" });

  console.log("3. Wallet Guardrail SDK Decisions:");
  console.log(`   - CheapSIM (5 USDC):            ${cheapSim.verdict} (${cheapSim.code})`);
  console.log(`   - DriftMobile (7 -> 11 USDC):   ${driftMobile.verdict} (${driftMobile.code})`);
  console.log(`   - Atlas eSIM (8 USDC):          ${atlas8.verdict} (${atlas8.code}), challenge=${atlas8.challengeHash?.slice(0, 16)}...\n`);

  // 5. Escalation via Solana Action / Blink (18 USDC > 15 USDC humanApprovalAbove)
  const atlas18Quote = makeQuote("seller:atlas-esim", 18 * USDC);
  const escalated = await evaluateAgentCheckout({
    purchaseId: "sol-p-2",
    idempotencyKey: "sol-k-4",
    mandate,
    quote: atlas18Quote,
    verification: atlasVerified,
    spentSoFar: 8 * USDC,
    now: NOW,
  });
  console.log(`4. High-Value Escalation (18 USDC): ${escalated.verdict} (${escalated.code})`);
  console.log(`   Blink URL: ${escalated.escalation?.blinkUrl}`);

  const approvalStore = new InMemoryApprovalStore();
  const approvalId = escalated.escalation!.approvalId;
  const ch18 = createChallenge("sol-p-2", atlas18Quote, "sol-k-4");
  approvalStore.set({
    approvalId,
    purchaseId: "sol-p-2",
    challengeHash: ch18.challengeHash,
    principalPubkey: walletPubkey,
    sellerName: "Atlas eSIM",
    sellerAgentId: "seller:atlas-esim",
    sellerVerified: true,
    amount: 18 * USDC,
    asset: "USDC",
    decimals: 6,
    remainingBudgetAfter: escalated.budget.remainingAfter,
    expiresAt,
    status: "pending",
  });
  const blinkGet = buildApprovalActionGet(approvalStore.get(approvalId)!, NOW, {
    baseUrl: "https://trusted-checkout-store.vercel.app",
  });
  const blinkPost = await handleApprovalActionPost(
    approvalStore,
    approvalId,
    { account: walletPubkey, decision: "approve" },
    NOW,
    async ({ memo }) => `SIMULATED_SOLANA_MEMO_TX(${memo})`
  );
  audit.append("sol-p-2", "policy.escalated", { approvalId, blinkTitle: blinkGet.title, httpStatus: blinkPost.httpStatus });
  console.log(`   Blink GET:  ${blinkGet.title}`);
  console.log(`   Blink POST: HTTP ${blinkPost.httpStatus} (${blinkPost.body && "status" in blinkPost.body ? blinkPost.body.status : "error"})\n`);

  // 6. Anchor audit chain head via Solana Memo (SIMULATED offline) & verify with browser-safe SDK
  const head = audit.head();
  const anchor = await new SimulatedSolanaMemoAnchor().anchor(head, "sol-p-2");
  const verified = await verifyPassportChain({ eventChainHead: head, eventCount: audit.events().length }, audit.events());
  const memoOk = verifyAnchorPayload(`TC1:${head}`, head);

  console.log(`5. Accountability Passport & Solana Memo Anchor (${anchor.mode}):`);
  console.log(`   events:       ${verified.eventCount}`);
  console.log(`   chainHead:    ${head}`);
  console.log(`   chainValid:   ${verified.ok}`);
  console.log(`   memoPayload:  TC1:${head.slice(0, 16)}... (valid=${memoOk})`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
