"use client";
import { useEffect, useState } from "react";
import { api, usd } from "@/lib/api";

// Phone approval (Anish). TODO: WebAuthn with @simplewebauthn/browser (startAuthentication).
export default function Approve({ params }: { params: Promise<{ id: string }> }) {
  const [intent, setIntent] = useState<any>(null);
  const [status, setStatus] = useState<string>("");
  useEffect(() => { api("/intents", { method: "POST", body: { decision_id: "dec_9a1", idea_id: "idea_plan3" } }).then(setIntent); }, []);
  if (!intent) return <p className="muted">Loading…</p>;
  const t = intent.terms;
  return (
    <div className="card" style={{ maxWidth: 420, margin: "24px auto", textAlign: "center" }}>
      <h2>Approve payment plan?</h2>
      <p className="muted">{intent.customer_id} · total {usd(intent.total_cents)}</p>
      <h1>{t.installments} × {usd(t.amount_each_cents)}</h1>
      <p className="muted">every {t.interval_days} days from {t.start_date}</p>
      <button onClick={async () => {
        const r = await api(`/intents/${intent.intent_id}/sign`, { method: "POST", body: {} });
        setStatus(r.status);
      }}>Approve with Face ID</button>
      {status && <p className={status === "signed" ? "green" : "red"}>{status}</p>}
      <p className="muted" style={{ fontSize: 12 }}>hash {intent.hash.slice(0, 16)}…</p>
    </div>
  );
}
