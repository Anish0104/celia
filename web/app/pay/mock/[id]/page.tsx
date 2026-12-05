"use client";
import { use, useEffect, useState } from "react";
import { api, apiErrorText, isOfflineError, usd } from "@/lib/api";
import { Bracket, Framed, Status } from "../../../_story/ui";

// Mock payment page (Anish). Swipelux is not confirmed, so the payment link points here.
// Nothing real moves: "Simulate payment received" calls the demo settle helper, which logs
// payment_received and sends the outcome to the learning loop.
export default function MockPay({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const [intent, setIntent] = useState<any>(null);
  const [outcome, setOutcome] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const [offline, setOffline] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    api(`/intents/${id}`).then(setIntent).catch((e) => {
      if (isOfflineError(e)) setOffline(true);
      else setError(apiErrorText(e));
    });
  }, [id]);

  const settle = async () => {
    setBusy(true);
    setError(""); setOffline(false);
    try {
      setOutcome(await api(`/payments/mock/${id}/settle`, { method: "POST" }));
    } catch (e: any) {
      if (isOfflineError(e)) setOffline(true);
      else setError(apiErrorText(e));
    } finally {
      setBusy(false);
    }
  };

  if (offline && !intent) return <div className="phone"><p className="muted">Backend offline.</p></div>;
  if (error && !intent) return <div className="phone"><p className="red">{error}</p></div>;
  if (!intent) return <div className="phone"><p className="muted">Loading…</p></div>;
  const t = intent.terms;
  const paid = outcome || intent.status === "paid";

  return (
    <div className="phone">
      <Bracket>Payment</Bracket>
      <Framed>
        <div style={{ textAlign: "center" }}>
          <p style={{ marginTop: 0 }}><span className="pill">sandbox · no real money</span></p>
          <div className="label">Installment 1 of {t.installments}</div>
          <div className="terms" style={{ margin: "10px 0 8px" }}>{usd(t.amount_each_cents)}</div>
          <p className="muted" style={{ marginTop: 0 }}>{intent.customer_id} · to the account on file</p>
        </div>

        {!paid && <div className="stack"><button className="primary" onClick={settle} disabled={busy}>{busy ? "Settling…" : "Simulate payment received"}</button></div>}
        {paid && <Status tone="ok">Payment received</Status>}
        {outcome && (
          <p className="muted">
            Recovered {usd(outcome.actual.recovered_cents)} on {outcome.actual.settled_date} · forecast p(on time){" "}
            {outcome.forecast.p_on_time}
            {typeof outcome.brier === "number" && <> · Brier {outcome.brier.toFixed(4)}</>}
            {outcome.trust?.limit_cents != null && <> · trust limit now {usd(outcome.trust.limit_cents)}</>}
            {" "}<span className="pill">demo</span>
          </p>
        )}
        {error && <p className="red">{error}</p>}
      </Framed>
    </div>
  );
}
