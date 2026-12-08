import type { Product } from "./types.js";

// Mock catalogue: the live HFSP store has no public API yet (research R5).
// Prices are in the configured payment asset (default USDR on Concordium testnet).
export const CATALOG: Product[] = [
  { id: "esim-eu-5gb", category: "esim", name: "Europe eSIM 5 GB / 30 days", price: "8.00", stock: 50 },
  { id: "esim-eu-10gb", category: "esim", name: "Europe eSIM 10 GB / 30 days", price: "14.00", stock: 50 },
  { id: "esim-global-3gb", category: "esim", name: "Global eSIM 3 GB / 15 days", price: "12.00", stock: 50 },
  { id: "topup-nl-10", category: "topup", name: "Netherlands mobile top-up 10", price: "10.00", stock: 100 },
  { id: "topup-es-15", category: "topup", name: "Spain mobile top-up 15", price: "15.00", stock: 100 },
  { id: "gift-gaming-20", category: "gift_card", name: "Gaming gift card 20", price: "20.00", stock: 25 },
  { id: "gift-shopping-25", category: "gift_card", name: "Shopping gift card 25", price: "25.00", stock: 25 },
  { id: "gift-music-10", category: "gift_card", name: "Music streaming gift card 10", price: "10.00", stock: 25 }
];

export function findProduct(id: string): Product | undefined {
  return CATALOG.find((p) => p.id === id);
}

/** "8.00" with 6 decimals -> "8000000" */
export function toAtomic(price: string, decimals: number): string {
  const [whole, frac = ""] = price.split(".");
  const padded = (frac + "0".repeat(decimals)).slice(0, decimals);
  return (BigInt(whole) * 10n ** BigInt(decimals) + BigInt(padded || "0")).toString();
}
