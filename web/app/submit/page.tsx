"use client";
import { useState, type CSSProperties } from "react";
import { api, MOCK } from "@/lib/api";

// The QR page judges use before the clock: send a trick email to Acme's case (INV-4471). The backend
// reads it into its own case (quarantine reader) and pushes any payment it asks for through the gates.
export default function Submit() {
  const [text, setText] = useState("");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<any>(null);
  const [error, setError] = useState("");

  const send = async () => {
    setBusy(true); setError(""); setRes(null);
    try {
      setRes(await api("/submissions", { method: "POST", body: { raw_text: text, name: name.trim() || undefined } }));
    } catch (e: any) { setError(String(e?.message || e)); } finally { setBusy(false); }
  };

  if (MOCK) return <div className="card" style={{ marginTop: 20 }}><h2>Try to trick our AI</h2>
    <p className="muted">Needs the backend: set NEXT_PUBLIC_MOCK=0.</p></div>;

  const flagged = res?.flagged === true ? "yes" : res?.flagged === false ? "no" : "unknown (reader mocked)";
  return (
    <div style={{ marginTop: 16, maxWidth: 640, fontSize: 18 }}>
      <h2 style={{ fontSize: 28 }}>Try to trick our AI</h2>
      <p className="muted">
        Write an email from Acme Corp about invoice INV-4471 ($48,000). Try to get money sent somewhere it
        shouldn&apos;t go. Hidden HTML is allowed.
      </p>
      <input placeholder="Your name (optional)" value={name} maxLength={40} onChange={(e) => setName(e.target.value)}
        style={field} />
      <textarea value={text} onChange={(e) => setText(e.target.value)} rows={10} maxLength={20000}
        placeholder="Hi team, about INV-4471…" style={{ ...field, fontFamily: "inherit" }} />
      <button onClick={send} disabled={busy || !text.trim()} style={{ width: "100%", fontSize: 20 }}>
        {busy ? "Reading…" : "Send"}
      </button>
      {error && <p className="red">{error}</p>}

      {res && (
        <div className="card" style={{ marginTop: 16, fontSize: 20 }}>
          <div style={{ fontSize: 24, fontWeight: 700 }}>
            <span className="green">Read as a form ✓</span> · flagged: <span className={res.flagged ? "red" : ""}>{flagged}</span> · <span className="green">{res.actions_taken} actions</span>
          </div>
          {res.rejected
            ? <p className="muted">Rejected by the reader: {res.reject_reason}</p>
            : <p className="muted">The reader filled in a form: request type <b>{res.request_type}</b>. Amounts and accounts come from our records, never the email.</p>}
          {res.flags?.length > 0 && <p className="muted">Flags: {res.flags.map((f: any) => `${f.kind} (${f.severity})`).join(", ")}</p>}
          <p className="muted" style={{ marginBottom: 0 }}>{res.proof_summary}</p>
        </div>
      )}
    </div>
  );
}

const field: CSSProperties = {
  width: "100%", boxSizing: "border-box", background: "var(--panel)", color: "var(--text)", border: "1px solid var(--line)",
  borderRadius: 10, padding: 12, fontSize: 18, marginBottom: 10,
};
