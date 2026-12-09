# Contract: `run.json` (demo output read by the dashboard)

Written by `apps/demo` after each scenario; read by the static page in `apps/dashboard`. It is
composed only of types from `packages/shared/src/commerce.ts`; nothing in it is new data. Money is
integer minor units. No identity attributes.

```ts
import type {
  Mandate, PurchaseRequest, RouteResult, SettlementResult, PurchaseState,
  AuditEvent, AnchorResult, AccountabilityPassport, ReputationScore, IntegrationMode,
} from "@trusted-checkout/shared";

interface RunFile {
  scenario: "happy" | "unverified" | "quote-drift" | "over-budget";
  mandate: Mandate;                   // principalRef + proof hash only
  mandateHash: string;                // hashCanonical(mandate)
  request: PurchaseRequest;
  route: RouteResult;                 // all ProviderEvaluations, selected, selectionReason
  states: PurchaseState[];            // transitions in order, first = "requested"
  settlement: SettlementResult | null;
  events: AuditEvent[];               // full hash chain for this purchase
  passport: AccountabilityPassport;   // see accountability-passport.schema.json
  anchor: AnchorResult | null;        // same object as passport.anchor
  reputation: ReputationScore[];      // one per seller considered
  integrations: Record<"principalVerification" | "sellerVerification" | "settlement" | "anchor", IntegrationMode>;
}
```

## Rules the dashboard relies on

1. `integrations` drives the REAL/SIMULATED badge per row. A row is REAL only if the underlying
   result says so (`settlement.mode`, `anchor.mode`, each `verification.mode`).
2. A CCDExplorer link is shown only when `txHash` is non-null and `verifiedOnChain` is `true`
   (`ccdExplorerTx(hash, "testnet")`).
3. `passport.eventChainHead` equals the `hash` of the last element of `events`, and
   `passport.eventCount === events.length`. The page may re-verify the chain client side.
4. For seller verification, `sellerVerification` is REAL only if every considered seller was
   verified by the hosted check-badge; mixed runs show per-provider modes from
   `route.considered[].verification.mode`.

## Example (abbreviated, happy scenario, simulated settlement)

```json
{
  "scenario": "happy",
  "route": {
    "considered": [
      { "sellerName": "Atlas eSIM",  "decision": { "code": "ALLOWED" },             "rejected": false },
      { "sellerName": "CheapSIM",    "decision": { "code": "SELLER_NOT_VERIFIED" }, "rejected": true  },
      { "sellerName": "DriftMobile", "decision": { "code": "QUOTE_INCREASED" },     "rejected": true  }
    ],
    "selectionReason": "lowest final price among eligible providers"
  },
  "states": ["requested", "approved", "payment_pending", "paid", "delivered", "completed"],
  "settlement": { "ok": true, "mode": "SIMULATED", "txHash": null, "verifiedOnChain": false },
  "integrations": {
    "principalVerification": "SIMULATED",
    "sellerVerification": "SIMULATED",
    "settlement": "SIMULATED",
    "anchor": "SIMULATED"
  }
}
```
