"use client";
import { useState } from "react";
import { passkeyError, registerPasskey } from "@/lib/passkey";
import { useTrustTier } from "@/lib/useTrustTier";
import Celia from "../_components/Celia";
import { Bracket, Framed, Status } from "../_story/ui";

// Passkey registration for the judge-CFO (Anish). One tap: Touch ID / Face ID creates a passkey
// bound to this site; the server stores its public key under the user handle.
export default function Register() {
  const [user, setUser] = useState("judge-1");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const tier = useTrustTier();

  const go = async () => {
    setBusy(true);
    setMsg(null);
    try {
      await registerPasskey(user.trim());
      setMsg({ ok: true, text: `Passkey registered for ${user}` });
    } catch (e) {
      setMsg({ ok: false, text: passkeyError(e) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="phone">
      <div className="phone-celia">
        <Celia mood={msg?.ok ? "signed" : busy ? "thinking" : "idle"} tier={tier} size={120} />
      </div>
      <Bracket>Passkey</Bracket>
      <Framed>
        <div style={{ textAlign: "center" }}>
          <h1 style={{ fontSize: 40, fontWeight: 300, margin: "0 0 12px" }}>Be my approver</h1>
          <p className="muted" style={{ marginTop: 0, fontSize: 16 }}>
            When something is over my limit, you approve it with this passkey. The private key never leaves your device.
          </p>
        </div>
        <div className="stack">
          <input value={user} onChange={(e) => setUser(e.target.value)} aria-label="User handle"
            style={{ fontSize: 18, textAlign: "center", width: "100%" }} />
          <button className="primary" onClick={go} disabled={busy || !user.trim()}>{busy ? "Waiting for Face ID…" : "Create passkey"}</button>
        </div>
        {msg && (msg.ok ? <div style={{ marginTop: 16 }}><Status tone="ok">{msg.text}</Status></div> : <p className="red">{msg.text}</p>)}
        {msg?.ok && <p style={{ textAlign: "center" }}><a href="/approve">Go to approvals →</a></p>}
      </Framed>
    </div>
  );
}
