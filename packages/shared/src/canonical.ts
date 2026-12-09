import { createHash } from "node:crypto";

/**
 * Deterministic canonical JSON (RFC 8785 style, sufficient for our data):
 * object keys sorted by code unit, no whitespace, no undefined values,
 * only finite numbers. Arrays keep their order.
 */
export function canonicalJson(value: unknown): string {
  if (value === null) return "null";
  switch (typeof value) {
    case "boolean": return value ? "true" : "false";
    case "number":
      if (!Number.isFinite(value)) throw new TypeError("canonicalJson: non-finite number");
      return JSON.stringify(value);
    case "string": return JSON.stringify(value);
    case "bigint": return JSON.stringify(value.toString());
    case "object": {
      if (Array.isArray(value)) return "[" + value.map((v) => canonicalJson(v === undefined ? null : v)).join(",") + "]";
      const obj = value as Record<string, unknown>;
      const keys = Object.keys(obj).filter((k) => obj[k] !== undefined).sort();
      return "{" + keys.map((k) => JSON.stringify(k) + ":" + canonicalJson(obj[k])).join(",") + "}";
    }
    default: throw new TypeError(`canonicalJson: unsupported ${typeof value}`);
  }
}

export const sha256 = (s: string | Uint8Array): string => createHash("sha256").update(s).digest("hex");
export const hashCanonical = (v: unknown): string => sha256(canonicalJson(v));
