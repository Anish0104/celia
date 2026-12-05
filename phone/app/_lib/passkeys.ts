// Face ID / Touch ID for the phone app (WebAuthn via @simplewebauthn/browser).
//
// Approve = the signing module's real flow: GET sign-options (challenge = intent hash) -> passkey -> POST sign.
//   Before the prompt the app recomputes the hash of what it DISPLAYS (canonical.ts) and checks it equals
//   both the stored intent's hash and the challenge, so you sign exactly what you saw.
// Decline = a passkey assertion over sha256(canonical({decision:"decline", intent_hash, intent_id})),
//   sent to POST /intents/{id}/decline (missing endpoint: until it exists the decline is kept on this phone).
import { startAuthentication, startRegistration } from "@simplewebauthn/browser";
import { base64urlToHex, decisionHash, hexToBytes, intentHash } from "./canonical";
import { ApiError, getIntent, http, isMock, markStatus, store } from "./client";
import type { Intent } from "./types";

export const CFO_USER = "cfo";
const CRED = "celia_cfo_credential";            // a real passkey, registered with the backend
const DEMO_CRED = "celia_cfo_credential_demo";  // demo mode's pretend one: must never hide the real setup

export function passkeySupport(): string | null {
  if (typeof window === "undefined") return null;
  if (!window.isSecureContext) return "Passkeys need HTTPS (or localhost). Open the deployed URL or a tunnel.";
  if (!("PublicKeyCredential" in window)) return "This browser does not support passkeys.";
  return null;
}

/** The CFO passkey on this device for the given mode. Older builds kept demo ids (24 hex characters) in the
 *  real slot, which made live mode skip the Face ID setup: those move to the demo slot. */
export function cfoCredential(demo = false): string | null {
  const real = store.get(CRED);
  if (real && /^[0-9a-f]{24}$/.test(real)) { store.set(DEMO_CRED, real); store.set(CRED, null); }
  return store.get(demo ? DEMO_CRED : CRED);
}
export const clearCfo = () => { store.set(CRED, null); store.set(DEMO_CRED, null); };

export async function becomeCfo(): Promise<string> {
  if (await isMock()) {   // simulated: a random id shaped like a real credential id
    const id = Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, "0")).join("");
    store.set(DEMO_CRED, id); return id;
  }
  const unsupported = passkeySupport();
  if (unsupported) throw new Error(unsupported);
  const optionsJSON = await http<any>("/passkeys/register/options", "POST", { user: CFO_USER });
  const credential = await startRegistration({ optionsJSON });
  const res = await http<{ ok: boolean; credential_id: string }>("/passkeys/register/verify", "POST", { user: CFO_USER, credential });
  store.set(CRED, res.credential_id || credential.id);
  return res.credential_id || credential.id;
}

export type SignResult =
  | { kind: "signed"; decision: "approve" | "decline"; hash: string; at: string; note?: string }
  | { kind: "tampered"; displayed: Intent; current: Intent; signedHash?: string; currentHash?: string }
  | { kind: "error"; message: string };

const b64url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

export async function decide(displayed: Intent, decision: "approve" | "decline"): Promise<SignResult> {
  const now = new Date().toISOString();
  try {
    const shownHash = await intentHash(displayed as unknown as Record<string, unknown>);
    const current = await getIntent(displayed.intent_id);
    if (current.hash !== displayed.hash || current.total_cents !== displayed.total_cents)
      return { kind: "tampered", displayed, current };
    if (displayed.hash && shownHash !== displayed.hash)
      return { kind: "tampered", displayed, current };

    if (await isMock()) {
      await new Promise((r) => setTimeout(r, 1200));   // the Face ID moment, simulated
      markStatus(displayed.intent_id, decision === "approve" ? "signed" : "declined");
      const h = decision === "approve" ? shownHash : await decisionHash("decline", displayed.intent_id, shownHash);
      return { kind: "signed", decision, hash: h, at: now };
    }

    if (decision === "approve") {
      const optionsJSON = await http<any>(`/intents/${displayed.intent_id}/sign-options`);
      if (base64urlToHex(optionsJSON.challenge) !== shownHash) return { kind: "tampered", displayed, current };
      const assertion = await startAuthentication({ optionsJSON });
      const signed = await http<Intent>(`/intents/${displayed.intent_id}/sign`, "POST", assertion);
      if (signed.status !== "signed") return { kind: "tampered", displayed, current: signed };
      markStatus(displayed.intent_id, "signed");
      return { kind: "signed", decision, hash: signed.hash, at: signed.signed_at || now };
    }

    const h = await decisionHash("decline", displayed.intent_id, shownHash);
    const cred = cfoCredential();
    const assertion = await startAuthentication({ optionsJSON: {
      challenge: b64url(hexToBytes(h)), rpId: window.location.hostname, userVerification: "required", timeout: 60000,
      allowCredentials: cred ? [{ id: cred, type: "public-key" }] : [],
    } });
    try {
      await http(`/intents/${displayed.intent_id}/decline`, "POST", { decision: "decline", decision_hash: h, assertion });
      markStatus(displayed.intent_id, "declined");
      return { kind: "signed", decision, hash: h, at: now };
    } catch (e) {
      if (e instanceof ApiError && (e.status === 404 || e.status === 405)) {
        markStatus(displayed.intent_id, "declined");
        return { kind: "signed", decision, hash: h, at: now,
                 note: "Signed on this phone. The server has no decline endpoint yet, so it is not in the ledger." };
      }
      throw e;
    }
  } catch (e: any) {
    if (e?.name === "NotAllowedError") return { kind: "error", message: "Cancelled or timed out. Try again." };
    return { kind: "error", message: String(e?.message || e) };
  }
}

/** Face ID before raising Celia's limit. The server does not verify this yet (POST /trust/promotion/approve takes {}). */
export async function confirmWithFaceId(what: Record<string, unknown>): Promise<boolean> {
  if (await isMock()) return true;
  const { canonicalJson, sha256Hex } = await import("./canonical");
  const h = await sha256Hex(canonicalJson(what));
  const cred = cfoCredential();
  await startAuthentication({ optionsJSON: {
    challenge: b64url(hexToBytes(h)), rpId: window.location.hostname, userVerification: "required", timeout: 60000,
    allowCredentials: cred ? [{ id: cred, type: "public-key" }] : [],
  } });
  return true;
}
