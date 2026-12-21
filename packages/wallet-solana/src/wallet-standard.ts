import type { Mandate } from "@trusted-checkout/shared";
import {
  encodeBase58,
  mandateHash,
  mandateSigningMessage,
  revocationSigningMessage,
  type SignedRevocation,
} from "@trusted-checkout/mandates";

/**
 * Minimal Wallet Standard subset implemented by Phantom, Solflare, Backpack, and any
 * Solana Wallet Standard browser extension or mobile adapter.
 */
export interface WalletStandardAccount {
  readonly address: string;
  readonly publicKey: Uint8Array;
  readonly chains?: readonly string[];
  readonly features?: readonly string[];
}

export interface WalletStandardProvider {
  readonly name: string;
  readonly icon?: string;
  readonly accounts: readonly WalletStandardAccount[];
  readonly features: {
    readonly "standard:connect"?: {
      connect(): Promise<{ accounts: readonly WalletStandardAccount[] }>;
    };
    readonly "standard:disconnect"?: {
      disconnect(): Promise<void>;
    };
    readonly "solana:signMessage"?: {
      signMessage(
        ...inputs: readonly { message: Uint8Array; account: WalletStandardAccount }[]
      ): Promise<readonly { signature: Uint8Array; signedMessage: Uint8Array }[]>;
    };
  };
}

export interface ConnectedSolanaWallet {
  readonly walletName: string;
  readonly account: WalletStandardAccount;
  readonly publicKeyBase58: string;
  signMessage(message: Uint8Array): Promise<Uint8Array>;
  disconnect(): Promise<void>;
}

/** Filters a Wallet Standard list to wallets supporting Solana message signing (Phantom, Solflare, etc.). */
export function filterSolanaWallets(wallets: readonly WalletStandardProvider[]): WalletStandardProvider[] {
  return wallets.filter((w) => Boolean(w.features["standard:connect"] && w.features["solana:signMessage"]));
}

/** Connects a Wallet Standard wallet (e.g. Phantom or Solflare) and returns a uniform signer handle. */
export async function connectSolanaWallet(provider: WalletStandardProvider): Promise<ConnectedSolanaWallet> {
  const connectFeature = provider.features["standard:connect"];
  const signFeature = provider.features["solana:signMessage"];
  if (!connectFeature || !signFeature) {
    throw new Error(`Wallet "${provider.name}" does not support standard:connect and solana:signMessage`);
  }
  const { accounts } = await connectFeature.connect();
  const account = accounts[0];
  if (!account) throw new Error(`Wallet "${provider.name}" returned no accounts`);

  return {
    walletName: provider.name,
    account,
    publicKeyBase58: account.address || encodeBase58(account.publicKey),
    async signMessage(message: Uint8Array): Promise<Uint8Array> {
      const results = await signFeature.signMessage({ message, account });
      const first = results[0];
      if (!first) throw new Error(`Wallet "${provider.name}" returned no signature`);
      return first.signature;
    },
    async disconnect(): Promise<void> {
      await provider.features["standard:disconnect"]?.disconnect();
    },
  };
}

/** Prompts Phantom/Solflare via `solana:signMessage` to sign a canonical Trusted Checkout mandate. */
export async function signMandateWithWallet(
  wallet: ConnectedSolanaWallet,
  mandate: Mandate,
  signedAt: Date = new Date()
): Promise<Mandate> {
  const normalized: Mandate = {
    ...mandate,
    chain: "solana",
    principalRef: `solana:${wallet.publicKeyBase58}`,
    principalVerification: { ...mandate.principalVerification },
    allowedCategories: [...mandate.allowedCategories],
  };
  const msg = mandateSigningMessage(normalized);
  const sigBytes = await wallet.signMessage(new TextEncoder().encode(msg));
  return {
    ...normalized,
    signature: {
      algorithm: "ed25519",
      publicKey: wallet.publicKeyBase58,
      signature: encodeBase58(sigBytes),
      signedAt: signedAt.toISOString(),
    },
  };
}

/** Prompts Phantom/Solflare via `solana:signMessage` to sign an immutable mandate revocation. */
export async function signRevocationWithWallet(
  wallet: ConnectedSolanaWallet,
  mandate: Mandate,
  revokedAt: Date = new Date()
): Promise<SignedRevocation> {
  const hash = mandateHash(mandate);
  const iso = revokedAt.toISOString();
  const msg = revocationSigningMessage(mandate.id, hash, iso);
  const sigBytes = await wallet.signMessage(new TextEncoder().encode(msg));
  return {
    mandateId: mandate.id,
    mandateHash: hash,
    revokedAt: iso,
    signature: {
      algorithm: "ed25519",
      publicKey: wallet.publicKeyBase58,
      signature: encodeBase58(sigBytes),
      signedAt: iso,
    },
  };
}
