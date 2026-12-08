import { createHash } from "node:crypto";

export interface CardInput {
  name: string;
  description: string;
  url: string; // public base URL of the agent or store
  version?: string;
  skills: { id: string; name: string; description: string; tags?: string[] }[];
  /** A2A extension block from GET /v1/get-badge-JSON/{badge} (`extension` field). Omit before registration. */
  badgeExtension?: Record<string, unknown>;
  /** ERC-8004 registrations entry from the same endpoint (`registrations_entry`). */
  registrationsEntry?: Record<string, unknown>;
}

/** Builds an A2A / ERC-8004 style Agent Card with the Verified by Concordium badge extension. */
export function buildAgentCard(i: CardInput): Record<string, unknown> {
  return {
    protocolVersion: "0.3.0",
    name: i.name,
    description: i.description,
    url: i.url,
    version: i.version ?? "0.1.0",
    provider: { organization: "HFSP Labs", url: "https://hfsp.cloud" },
    capabilities: {
      streaming: false,
      extensions: i.badgeExtension ? [i.badgeExtension] : []
    },
    defaultInputModes: ["text/plain"],
    defaultOutputModes: ["application/json"],
    skills: i.skills,
    ...(i.registrationsEntry ? { registrations: [i.registrationsEntry] } : {})
  };
}

/** Canonical bytes we host and hash: 2-space JSON with a trailing newline. Host EXACTLY these bytes. */
export function serialiseCard(card: Record<string, unknown>): string {
  return JSON.stringify(card, null, 2) + "\n";
}

export function sha256Hex(s: string | Buffer): string {
  return createHash("sha256").update(s).digest("hex");
}
