"use client";
import { useState } from "react";
import { api, usd } from "@/lib/api";
import { passkeyError, signIntent } from "@/lib/passkey";

// The phone approval card: exact terms in large type, then Touch ID / Face ID.
// Used by /approve/[id] and /approve/latest.
export default function IntentApproval({ intent, onDone, onBusy }:
  { intent: any; onDone?: (signed: any) => void; onBusy?: (busy: boolean) => void }) {
  const [result, setResult] = useState<any>(intent.status === "pending" ? null : intent);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [payment, setPayment] = useState<any>(null);
  const t = intent.terms;
  const isSigned = (s?: string) => s === "signed" || s === "paid";

  const createLink = async () => {
    setError("");
    try {
      setPayment(await api(`/intents/${intent.intent_id}/pay`, { method: "POST" }));
    } catch (e: any) {
      setError(String(e?.message || e)); // e.g. 409 terms changed since signing
    }
  };

  const approve = async () => {
    setBusy(true);
    onBusy?.(true);
    setError("");
    try {
      const r = await signIntent(intent.intent_id);
      setResult(r);
      onDone?.(r);
    } catch (e) {
      setError(passkeyError(e)); // prompt cancelled or API error: the intent is still pending
    } finally {
      setBusy(false);
      onBusy?.(false);
    }
  };

  const shown = result ?? intent;
  return (
    <div className="card" style={{ maxWidth: 420, margin: "24px auto", textAlign: "center" }}>
      <h2>Approve payment plan?</h2>
      <p className="muted">{intent.customer_id} · {intent.invoice_id ?? ""} · total {usd(intent.total_cents)}</p>
      <h1>{t.installments} × {usd(t.amount_each_cents)}</h1>
      <p className="muted">
        every {t.interval_days} days from {t.start_date}
        {t.discount_pct ? ` · ${t.discount_pct}% discount` : ""} · to the account on file
      </p>

      {!result && (
        <button onClick={approve} disabled={busy}>{busy ? "Waiting for Touch ID…" : "Approve with Touch ID / Face ID"}</button>
      )}
      {isSigned(result?.status) && <h2 className="green">Signed ✓</h2>}
      {result && !isSigned(result.status) && <h2 className="red">Invalid ✗</h2>}
      {result?.signed_by && <p className="muted">by {result.signed_by} at {result.signed_at}</p>}

      {isSigned(result?.status) && !payment && (
        <button onClick={createLink}>Create payment link</button>
      )}
      {payment && (
        <p>
          <span className="pill">{payment.provider ?? "mock"} · {payment.status}</span>{" "}
          <a href={payment.payment_url}>Open payment page →</a>
        </p>
      )}
      {error && <p className="red">{error}</p>}

      <p className="muted" style={{ fontSize: 12, wordBreak: "break-all" }}>
        {intent.intent_id} · hash {shown.hash.slice(0, 16)}…
      </p>
    </div>
  );
}
