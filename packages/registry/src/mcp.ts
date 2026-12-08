/** Minimal JSON-RPC client for the hosted Concordium Agent Registry MCP server (no keys held there). */
export class RegistryMcp {
  private id = 0;
  constructor(private url = "https://agent-registry-mcp.concordium.com/mcp", private network: "testnet" | "mainnet" = "testnet") {}

  async call<T = any>(name: string, args: Record<string, unknown> = {}): Promise<T> {
    const res = await fetch(this.url, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
      body: JSON.stringify({ jsonrpc: "2.0", id: ++this.id, method: "tools/call", params: { name, arguments: { network: this.network, ...args } } })
    });
    const text = await res.text();
    const json = JSON.parse(text.startsWith("event:") || text.startsWith("data:") ? text.split("\n").find((l) => l.startsWith("data:"))!.slice(5) : text);
    if (json.error) throw new Error(`${name}: ${json.error.message ?? JSON.stringify(json.error)}`);
    const content = json.result?.content?.[0]?.text ?? "{}";
    if (json.result?.isError) throw new Error(`${name}: ${content}`);
    try { return JSON.parse(content) as T; } catch { return content as T; }
  }
}
