"use client";
import { useState } from "react";
import { api, usd } from "@/lib/api";
import { passkeyError, signIntent } from "@/lib/passkey";
import { useTrustTier } from "@/lib/useTrustTier";
import Celia, { type Mood } from "../_components/Celia";
import { Fingerprint, Pill } from "../_components/labels";

// The phone approval card (mobile first): the exact signed terms in large type, then Face ID /
// Touch ID. Used by /approve/[id] and /approve. "Reject" signs nothing and sends nothing.
export default function IntentApproval({ intent, onDone, onBusy }:
  { intent: any; onDone?: (signed: any) => void; onBusy?: (busy: boolean) => void }) {
  const [result, setResult] = useState<any>(intent.status === "pending" ? null : intent);
  const [rejected, setRejected] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [payment, setPayment] = useState<any>(null);
  const tier = useTrustTier();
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

  const reject = () => { setRejected(true); onDone?.(null); };

  const shown = result ?? intent;
  const signed = isSigned(result?.status);
  const invalid = result && !signed;
  const [mood, line]: [Mood, string] =
    signed ? ["signed", "Signed. Thank you!"]
    : invalid ? ["blocked", "That signature didn't match the terms. Nothing moves."]
    : rejected ? ["idle", "Okay, I won't do it. Nothing was signed."]
    : busy ? ["thinking", "Waiting for your Face ID…"]
    : ["asking", "I need your OK for this one."];

  return (
    <div className="phone">
      <div className="phone-celia">
        <span className="celia-glow sm" aria-hidden />
        <Celia mood={mood} tier={tier} size="small" />
        <div key={line} className="bubble">{line}</div>
      </div>

      <div className="card" style={{ marginTop: 16, textAlign: "center" }}>
        <div className="label">Approve this payment plan</div>
        <div className="terms" style={{ margin: "12px 0 6px" }}>{t.installments} × {usd(t.amount_each_cents)}</div>
        <div className="muted" style={{ fontSize: 16 }}>every {t.interval_days} days from {t.start_date}</div>

        <dl className="kv">
          <dt>Customer</dt><dd>{intent.customer_id}</dd>
          {intent.invoice_id && <><dt>Invoice</dt><dd>{intent.invoice_id}</dd></>}
          <dt>Total</dt><dd>{usd(intent.total_cents)}</dd>
          {t.discount_pct ? <><dt>Discount</dt><dd>{t.discount_pct}%</dd></> : null}
          <dt>Paid to</dt><dd>{intent.payee === "account_on_file" ? "the account on file" : intent.payee}</dd>
        </dl>

        {!result && !rejected && (
          <div className="stack">
            <button className="go with-ic" onClick={approve} disabled={busy}>
              <span className="btn-dot" aria-hidden><span className="material-symbols-rounded">face</span></span>
              <span className="btn-text">{busy ? "Waiting for Face ID…" : "Approve with Face ID"}</span>
            </button>
            <button className="secondary" onClick={reject} disabled={busy}>Reject</button>
          </div>
        )}
        {signed && <div className="status ok">Signed ✓</div>}
        {invalid && <div className="status bad">Signature invalid · nothing moves</div>}
        {rejected && <div className="status ask">Rejected · nothing signed</div>}
        {result?.signed_by && <p className="muted" style={{ fontSize: 14 }}>by {result.signed_by} at {result.signed_at}</p>}

        {signed && !payment && (
          <div className="stack" style={{ marginTop: 12 }}><button onClick={createLink}>Create payment link</button></div>
        )}
        {payment && (
          <p>
            <Pill>{payment.provider ?? "mock"} · sandbox</Pill>{" "}
            <a href={payment.payment_url}>Open payment page →</a>
          </p>
        )}
        {error && <p className="red">{error}</p>}

        <p className="faint" style={{ fontSize: 13, marginBottom: 0 }}>
          You sign exactly these terms · <Fingerprint hash={shown.hash} />
        </p>
      </div>
    </div>
  );
}
