"use client";
import { useState } from "react";
import { passkeyError, registerPasskey } from "@/lib/passkey";
import { useTrustTier } from "@/lib/useTrustTier";
import Celia from "../_components/Celia";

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
      <div className="card" style={{ textAlign: "center" }}>
        <div className="phone-celia">
          <span className="celia-glow sm" aria-hidden />
          <Celia mood={msg?.ok ? "signed" : busy ? "thinking" : "idle"} tier={tier} size={150} />
        </div>
        <h1 style={{ fontSize: 28, margin: "12px 0 8px", letterSpacing: "-0.8px" }}>Be my approver</h1>
        <p className="muted" style={{ marginTop: 0 }}>
          When something is over my limit, you approve it with this passkey. The private key never leaves your device.
        </p>
        <div className="stack">
          <input value={user} onChange={(e) => setUser(e.target.value)} aria-label="User handle"
            style={{ fontSize: 18, textAlign: "center", width: "100%" }} />
          <button onClick={go} disabled={busy || !user.trim()}>{busy ? "Waiting for Face ID…" : "Create passkey"}</button>
        </div>
        {msg && (msg.ok ? <div className="status ok" style={{ marginTop: 16, fontSize: 18 }}>✓ {msg.text}</div> : <p className="red">{msg.text}</p>)}
        {msg?.ok && <p><a href="/approve">Go to approvals →</a></p>}
      </div>
    </div>
  );
}
