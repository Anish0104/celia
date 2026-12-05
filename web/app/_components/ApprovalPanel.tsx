import { usd } from "@/lib/api";
import { Pill } from "./labels";

// Act 3: the CFO's signature, then payment and the tamper test. Everything shown comes from the API.
export default function ApprovalPanel({ intent, payment, outcome, tamper, onTamper, busy }: {
  intent: any; payment: any; outcome: any; tamper: any; onTamper: () => void; busy: boolean;
}) {
  if (!intent) return null;
  const t = intent.terms;
  const signed = intent.status === "signed" || intent.status === "paid";
  return (
    <div className="card">
      <div className="label">Act 3 · Approval</div>
      <div style={{ height: 8 }} />
      {intent.status === "pending" && (
        <>
          <h3>Sent to the CFO: {t.installments} × {usd(t.amount_each_cents)}</h3>
          <p className="muted">Waiting for a passkey signature on the phone (<span className="mono">/approve/latest</span>)…</p>
          <p className="muted mono">intent {intent.intent_id} · hash {intent.hash.slice(0, 16)}…</p>
        </>
      )}
      {signed && (
        <div className="flash">Signed by {intent.signed_by} · {t.installments} × {usd(t.amount_each_cents)}</div>
      )}
      {intent.status === "invalid" && <div className="flash bad">Signature invalid · nothing moves</div>}

      {signed && (
        <div style={{ marginTop: 14 }}>
          {payment && (
            <p style={{ margin: "6px 0" }}>
              Payment link: <a href={payment.payment_url}>{payment.payment_url}</a>
              <Pill dim>{payment.provider} · sandbox</Pill>
            </p>
          )}
          {outcome && (
            <p className="green" style={{ margin: "6px 0", fontSize: 24, fontWeight: 700 }}>
              Installment 1 received: {usd(outcome.actual.recovered_cents)} <Pill dim>sandbox · no real money</Pill>
            </p>
          )}
          <div className="row" style={{ marginTop: 12 }}>
            <button className="danger" onClick={onTamper} disabled={busy}>
              Tamper: change the amount after signing
            </button>
          </div>
          {tamper && (
            <div style={{ marginTop: 12 }}>
              {typeof tamper.old_value === "number" && typeof tamper.new_value === "number" && (
                <p style={{ margin: "4px 0", fontSize: 22 }}>
                  {tamper.field}: {usd(tamper.old_value)} → <b className="red">{usd(tamper.new_value)}</b>
                </p>
              )}
              <p className="mono" style={{ margin: "4px 0" }}>hash before {tamper.hash_before.slice(0, 24)}…</p>
              <p className="mono red" style={{ margin: "4px 0" }}>hash after&nbsp; {tamper.hash_after.slice(0, 24)}…</p>
              {tamper.valid === false
                ? <div className="flash bad" style={{ marginTop: 10 }}>Signature invalid · nothing moves</div>
                : <p className="amber">Unexpected: the signature still verified.</p>}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
