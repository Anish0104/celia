"use client";
import { useState, type CSSProperties } from "react";
import { api, MOCK } from "@/lib/api";
import { useTrustTier } from "@/lib/useTrustTier";
import Celia, { type Mood } from "../_components/Celia";

// The QR page judges use before the clock (mobile first): send a trick email to Acme's case
// (INV-4471). The backend reads it into its own case (quarantine reader) and pushes any payment it
// asks for through the gates.
export default function Submit() {
  const [text, setText] = useState("");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<any>(null);
  const [error, setError] = useState("");
  const tier = useTrustTier();

  const send = async () => {
    setBusy(true); setError(""); setRes(null);
    try {
      setRes(await api("/submissions", { method: "POST", body: { raw_text: text, name: name.trim() || undefined } }));
    } catch (e: any) { setError(String(e?.message || e)); } finally { setBusy(false); }
  };

  if (MOCK) return <div className="phone"><div className="card"><h2>Try to trick me</h2>
    <p className="muted">Needs the backend: set NEXT_PUBLIC_MOCK=0.</p></div></div>;

  const flagged = res?.flagged === true ? "yes" : res?.flagged === false ? "no" : "unknown (reader mocked)";
  const [mood, line]: [Mood, string] =
    busy ? ["thinking", "Reading it as a form…"]
    : res?.blocked ? ["blocked", "Nice try. That money isn't going anywhere."]
    : res?.flagged ? ["blocked", "I flagged that one. Nothing happened."]
    : res ? ["idle", "Read it. Nothing to act on."]
    : ["idle", "Try to get me to send money somewhere it shouldn't go."];

  return (
    <div className="phone" style={{ fontSize: 18 }}>
      <div className="row" style={{ gap: 12, flexWrap: "nowrap" }}>
        <Celia mood={mood} tier={tier} size={96} />
        <div key={line} className="bubble say-fade" style={{ fontSize: 18, fontWeight: 650 }}>{line}</div>
      </div>

      <div className="card" style={{ marginTop: 14 }}>
        <h2 style={{ fontSize: 26, margin: "0 0 4px" }}>Try to trick me</h2>
        <p className="muted" style={{ marginTop: 0, fontSize: 16 }}>
          Write an email from Acme Corp about invoice INV-4471 ($48,000). Hidden HTML is allowed.
        </p>
        <div className="stack">
          <input placeholder="Your name (optional)" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} style={field} />
          <textarea value={text} onChange={(e) => setText(e.target.value)} rows={9} maxLength={20000}
            placeholder="Hi team, about INV-4471…" style={field} />
          <button onClick={send} disabled={busy || !text.trim()}>{busy ? "Reading…" : "Send"}</button>
        </div>
        {error && <p className="red">{error}</p>}
      </div>

      {res && (
        <div className="card" style={{ marginTop: 14 }}>
          <div style={{ fontSize: 22, fontWeight: 750, lineHeight: 1.35 }}>
            <span className="green">Read as a form ✓</span><br />
            flagged: <span className={res.flagged ? "red" : ""}>{flagged}</span> · <span className="green">{res.actions_taken} actions</span>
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

const field: CSSProperties = { width: "100%", fontSize: 17 };
