import type { AgentCard } from "@trusted-checkout/shared";
import { canonicalJson, sha256 } from "@trusted-checkout/shared";

export const CONCORDIUM_BADGE_EXTENSION = "https://docs.concordium.com/a2a-extensions/concordium-badge/v1";

const isStr = (v: unknown, min = 1): v is string => typeof v === "string" && v.trim().length >= min;
const isUrl = (v: unknown) => { if (!isStr(v)) return false; try { const u = new URL(v as string); return u.protocol === "https:" || u.protocol === "http:"; } catch { return false; } };

/** Structural validation of an A2A / ERC-8004 style Agent Card as we publish them. */
export function validateAgentCard(input: unknown): { ok: true; card: AgentCard } | { ok: false; errors: string[] } {
  const e: string[] = [];
  if (!input || typeof input !== "object" || Array.isArray(input)) return { ok: false, errors: ["card must be a JSON object"] };
  const c = input as Record<string, any>;
  if (c.protocolVersion !== undefined && !isStr(c.protocolVersion)) e.push("protocolVersion must be a string when present");
  for (const k of ["name", "description", "version"]) if (!isStr(c[k])) e.push(`${k} must be a non-empty string`);
  if (!isUrl(c.url)) e.push("url must be an http(s) URL");
  if (!c.capabilities || typeof c.capabilities !== "object") e.push("capabilities must be an object");
  else if (!Array.isArray(c.capabilities.extensions)) e.push("capabilities.extensions must be an array");
  else c.capabilities.extensions.forEach((x: any, i: number) => { if (!x || !isStr(x.uri)) e.push(`capabilities.extensions[${i}].uri must be a string`); });
  for (const k of ["defaultInputModes", "defaultOutputModes"]) if (!Array.isArray(c[k]) || !c[k].length || !c[k].every((m: unknown) => isStr(m))) e.push(`${k} must be a non-empty string array`);
  if (!Array.isArray(c.skills) || !c.skills.length) e.push("skills must be a non-empty array");
  else c.skills.forEach((s: any, i: number) => { for (const k of ["id", "name", "description"]) if (!s || !isStr(s[k])) e.push(`skills[${i}].${k} must be a non-empty string`); });
  if (c.provider !== undefined && (!isStr(c.provider?.organization) || !isUrl(c.provider?.url))) e.push("provider needs organization and an http(s) url");
  if (c.registrations !== undefined && !Array.isArray(c.registrations)) e.push("registrations must be an array");
  return e.length ? { ok: false, errors: e } : { ok: true, card: c as AgentCard };
}

export const hasConcordiumBadge = (card: AgentCard) => card.capabilities.extensions.some((x) => x.uri === CONCORDIUM_BADGE_EXTENSION);

/** Two hashes: the deterministic canonical-JSON hash, and the SHA-256 of the exact hosted bytes (what CIS-8004 pins). */
export function agentCardHashes(bytes: string): { canonical: string; hostedBytes: string } {
  return { canonical: sha256(canonicalJson(JSON.parse(bytes))), hostedBytes: sha256(bytes) };
}
