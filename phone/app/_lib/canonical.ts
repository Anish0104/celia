// Canonical JSON + SHA-256, byte-for-byte the same as shared/canonical.py:
//   json.dumps(obj, sort_keys=True, separators=(",", ":"), ensure_ascii=False)
// Checked against shared/fixtures/canonical_vectors.json (written by the backend) in _tests.
// Limits (same as the signed fields allow): integers, strings, booleans, null, arrays, objects.
// Python writes a float like 1.0 as "1.0"; JS cannot tell 1.0 from 1, so floats are rejected.

function canon(v: unknown): string {
  if (v === null) return "null";
  if (typeof v === "boolean") return v ? "true" : "false";
  if (typeof v === "number") {
    if (!Number.isInteger(v)) throw new Error("canonical JSON: only integers (money is integer cents)");
    return String(v);
  }
  if (typeof v === "string") return JSON.stringify(v); // same escapes as Python with ensure_ascii=False
  if (Array.isArray(v)) return "[" + v.map(canon).join(",") + "]";
  if (typeof v === "object") {
    // Python sorts str keys by code point; for BMP text that equals JS's UTF-16 order.
    const keys = Object.keys(v as object).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    return "{" + keys.map((k) => JSON.stringify(k) + ":" + canon((v as Record<string, unknown>)[k])).join(",") + "}";
  }
  throw new Error(`canonical JSON: unsupported ${typeof v}`);
}

export const canonicalJson = (obj: unknown): string => canon(obj);

export async function sha256Hex(text: string): Promise<string> {
  const bytes = new TextEncoder().encode(text);
  const digest = await globalThis.crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

// The fields the signing module signs (server/signing/api.py canonical_of).
export const SIGNED_FIELDS = ["customer_id", "intent_id", "invoice_id", "payee", "terms", "total_cents"] as const;

export function signedPart(intent: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const k of SIGNED_FIELDS) out[k] = intent[k] ?? null;
  return out;
}

export const intentHash = (intent: Record<string, unknown>) => sha256Hex(canonicalJson(signedPart(intent)));

/** What a decision signs: the decision word bound to the exact intent hash. */
export const decisionHash = (decision: "approve" | "decline", intentId: string, intentHashHex: string) =>
  sha256Hex(canonicalJson({ decision, intent_hash: intentHashHex, intent_id: intentId }));

export function hexToBytes(hex: string): Uint8Array {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
}

export function base64urlToHex(b64url: string): string {
  const b64 = b64url.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((b64url.length + 3) % 4);
  const bin = typeof atob === "function" ? atob(b64) : Buffer.from(b64, "base64").toString("binary");
  return Array.from(bin, (c) => c.charCodeAt(0).toString(16).padStart(2, "0")).join("");
}
