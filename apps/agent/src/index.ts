import { buildShopper } from "./agent.js";

const prompt = process.argv.slice(2).join(" ") || "Buy me a 5 GB Europe eSIM, budget 10.";
const { agent, mcp } = await buildShopper();
const res = await agent.generate(prompt, { maxSteps: 8 } as any);
console.log(res.text);
await mcp.disconnect().catch(() => {});
