"use client";
import { useState } from "react";
import { passkeyError, registerPasskey } from "@/lib/passkey";

// Passkey registration for the judge-CFO (Anish). One tap: Touch ID / Face ID creates a passkey
// bound to this site; the server stores its public key under the user handle.
export default function Register() {
  const [user, setUser] = useState("judge-1");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const go = async () => {
    setBusy(true);
    setMsg(null);
    try {
      const r = await registerPasskey(user.trim());
      setMsg({ ok: true, text: `Passkey registered for ${user} (credential ${r.credential_id.slice(0, 12)}…)` });
    } catch (e) {
      setMsg({ ok: false, text: passkeyError(e) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="card" style={{ maxWidth: 420, margin: "24px auto", textAlign: "center" }}>
      <h2>Register passkey</h2>
      <p className="muted">The approver signs payment terms with this passkey. The private key never leaves the device.</p>
      <p>
        <input value={user} onChange={(e) => setUser(e.target.value)} aria-label="User handle"
          style={{ fontSize: 18, padding: 10, borderRadius: 10, border: "1px solid var(--line)",
                   background: "var(--bg)", color: "var(--text)", textAlign: "center", width: "100%" }} />
      </p>
      <button onClick={go} disabled={busy || !user.trim()}>{busy ? "Waiting for Touch ID…" : "Create passkey"}</button>
      {msg && <p className={msg.ok ? "green" : "red"}>{msg.ok ? "✓ " : ""}{msg.text}</p>}
      {msg?.ok && <p><a href="/approve/latest">Go to approvals →</a></p>}
    </div>
  );
}
