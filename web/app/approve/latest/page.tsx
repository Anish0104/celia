"use client";
import { useEffect, useRef, useState } from "react";
import { api, usd } from "@/lib/api";

// Phone approval for whatever intent is newest and still pending (Anish).
// Polls GET /intents/latest every 2 s (fixture intent.json in mock mode), so the phone can sit on
// one URL during the demo. TODO: WebAuthn with @simplewebauthn/browser, same as /approve/[id].
const POLL_MS = 2000;

export default function ApproveLatest() {
  const [intent, setIntent] = useState<any>(null);
  const [status, setStatus] = useState<string>("");
  const [error, setError] = useState<string>("");
  const busy = useRef(false);               // pause polling while a signature is in flight
  const done = useRef<Set<string>>(new Set()); // intents already signed or rejected here
  const shown = useRef<string | null>(null);    // intent_id currently on screen

  useEffect(() => {
    let stop = false;
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      if (!busy.current) {
        try {
          const next = await api("/intents/latest");
          setError("");
          if (!done.current.has(next.intent_id) && next.intent_id !== shown.current) {
            shown.current = next.intent_id; // a new request arrived: show it fresh
            setIntent(next);
            setStatus("");
          }
        } catch (e: any) {
          // 404 = nothing pending yet; keep waiting. Anything else: show it, keep polling.
          if (!String(e?.message).endsWith("404")) setError(String(e?.message || e));
        }
      }
      if (!stop) timer = setTimeout(poll, POLL_MS);
    };
    poll();
    return () => { stop = true; clearTimeout(timer); };
  }, []);

  const sign = async () => {
    busy.current = true;
    try {
      const r = await api(`/intents/${intent.intent_id}/sign`, { method: "POST", body: {} });
      setStatus(r.status);
      done.current.add(intent.intent_id);
    } catch (e: any) {
      setError(String(e?.message || e));
    } finally {
      busy.current = false;
    }
  };

  if (!intent)
    return (
      <div className="card" style={{ maxWidth: 420, margin: "24px auto", textAlign: "center" }}>
        <h2>Waiting for an approval request…</h2>
        <p className="muted">Checking every 2 seconds.</p>
        {error && <p className="red">{error}</p>}
      </div>
    );

  const t = intent.terms;
  return (
    <div className="card" style={{ maxWidth: 420, margin: "24px auto", textAlign: "center" }}>
      <h2>Approve payment plan?</h2>
      <p className="muted">{intent.customer_id} · total {usd(intent.total_cents)}</p>
      <h1>{t.installments} × {usd(t.amount_each_cents)}</h1>
      <p className="muted">every {t.interval_days} days from {t.start_date}</p>
      {!status && <button onClick={sign}>Approve with Face ID</button>}
      {status && <p className={status === "signed" ? "green" : "red"}>{status}</p>}
      {status && <p className="muted">Waiting for the next request…</p>}
      {error && <p className="red">{error}</p>}
      <p className="muted" style={{ fontSize: 12 }}>{intent.intent_id} · hash {intent.hash.slice(0, 16)}…</p>
    </div>
  );
}
