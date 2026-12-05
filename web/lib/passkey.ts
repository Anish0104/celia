// Passkey (WebAuthn) helpers. The browser only signs; the server builds the challenge (the intent
// hash) and verifies the result against terms it recomputes itself.
import { startAuthentication, startRegistration } from "@simplewebauthn/browser";
import { api, apiErrorText, MOCK } from "@/lib/api";

export async function registerPasskey(user: string): Promise<{ ok: boolean; credential_id: string }> {
  if (MOCK) throw new Error("Passkeys need the real backend: set NEXT_PUBLIC_MOCK=0 in web/.env.local");
  const optionsJSON = await api("/passkeys/register/options", { method: "POST", body: { user } });
  const credential = await startRegistration({ optionsJSON });
  return api("/passkeys/register/verify", { method: "POST", body: { user, credential } });
}

/** sign-options (challenge = intent hash) -> Touch ID / Face ID -> POST sign. Returns the Intent. */
export async function signIntent(intentId: string): Promise<any> {
  if (MOCK) return api(`/intents/${intentId}/sign`, { method: "POST", body: {} }); // fixture: signed
  const optionsJSON = await api(`/intents/${intentId}/sign-options`);
  const assertion = await startAuthentication({ optionsJSON });
  return api(`/intents/${intentId}/sign`, { method: "POST", body: assertion });
}

/** Readable message for a WebAuthn or API error (cancelled prompt, no passkey, ...). */
export function passkeyError(e: any): string {
  if (e?.name === "NotAllowedError") return "Cancelled or timed out. Try again.";
  if (e?.name === "InvalidStateError") return "This device already has a passkey for this user.";
  return apiErrorText(e);
}
