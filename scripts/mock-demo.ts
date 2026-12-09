/**
 * Offline walkthrough of the whole Trusted Checkout flow, with the registry, the
 * identity proof and the x402 payment simulated (MOCK_MODE=1). Same gates, same
 * order of checks, same spend log as on testnet.
 *
 *   pnpm mock-demo            # prints the story and exits
 *   pnpm mock-demo --serve    # keeps the store running on :3001 for the buyer page
 */
process.env.MOCK_MODE = "1";
process.env.DATABASE_URL ??= ":memory:";
process.env.SPEND_CAP_DAILY ??= "20";

const { formatMoney } = await import("@trusted-checkout/policy-engine");
const { buildApp } = await import("../apps/store-api/src/build.js");
const { mockPaymentHeader } = await import("../apps/store-api/src/mock.js");

const { app } = await buildApp();
const serve = process.argv.includes("--serve");
const port = serve ? Number(process.env.PORT ?? 3001) : 0;
const server = app.listen(port);
await new Promise((r) => server.once("listening", r));
const base = `http://localhost:${(server.address() as any).port}`;

const AGENT = "demo-agent";
let nonce = 1;
const c = { dim: "\x1b[2m", g: "\x1b[32m", r: "\x1b[31m", y: "\x1b[33m", b: "\x1b[1m", x: "\x1b[0m" };
const step = (t: string) => console.log(`\n${c.b}${t}${c.x}`);
const show = (status: number, body: unknown) =>
  console.log(`  ${status < 300 ? c.g : status === 402 ? c.y : c.r}${status}${c.x} ${c.dim}${JSON.stringify(body)}${c.x}`);

async function call(method: string, path: string, opts: { badge?: string; body?: unknown; pay?: boolean } = {}) {
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (opts.badge) headers["x-agent-badge"] = opts.badge;
  if (opts.pay) headers["payment-signature"] = mockPaymentHeader("agent-account", nonce++);
  const res = await fetch(base + path, { method, headers, body: opts.body ? JSON.stringify(opts.body) : undefined });
  const body = await res.json().catch(() => ({}));
  show(res.status, body);
  return { status: res.status, body: body as any };
}

async function buy(badge: string, productId: string) {
  const first = await call("POST", `/orders/${productId}`, { badge });
  if (first.status !== 402) return first;
  console.log(`  ${c.dim}agent signs a sponsored payment and retries…${c.x}`);
  await new Promise((r) => setTimeout(r, 50));
  return call("POST", `/orders/${productId}`, { badge, pay: true });
}

step("1. An unregistered agent asks to buy: refused before any price is shown");
await call("POST", "/orders/esim-eu-5gb", { badge: "unknown-agent" });

step("2. A registered agent with a revoked registry entry: refused");
await call("POST", "/orders/esim-eu-5gb", { badge: "demo-revoked" });

step("3. A valid agent whose owner has not proven eligibility yet: refused");
await call("POST", "/orders/esim-eu-5gb", { badge: AGENT });

step("4. The owner proves 18+ and a non-sanctioned nationality (zero-knowledge, simulated here)");
const ch = await call("GET", "/grants/challenge", { badge: AGENT });
await call("POST", "/grants", { badge: AGENT, body: { challenge: ch.body.challenge, presentation: JSON.stringify({ mock: true, challenge: ch.body.challenge, adult: true, sanctioned: false }) } });

step("5. The agent buys an eSIM: 402 Payment Required, then a sponsored payment, then the code");
await buy(AGENT, "esim-eu-5gb");

step("6. The agent tries to go over its daily cap: refused, and the refusal is logged");
await buy(AGENT, process.argv.find((a) => a.startsWith("--big="))?.slice(6) ?? "gift-shopping-25");

await new Promise((r) => setTimeout(r, 100));
step("7. The owner's spend log for this agent");
const log = await fetch(`${base}/agents/${AGENT}/spend`).then((r) => r.json());
for (const e of log as any[]) {
  const amt = e.amount ? formatMoney(Number(e.amount), 6, e.asset) : "";
  console.log(`  ${e.decision === "allowed" ? c.g : c.r}${e.decision.padEnd(8)}${c.x} ${(e.reason ?? "").padEnd(20)} ${(e.productId ?? "").padEnd(20)} ${amt.padEnd(12)} ${e.txHash ?? ""}`);
}

if (serve) console.log(`\nStore (mock) running at ${base}/?badge=${AGENT}`);
else server.close();
