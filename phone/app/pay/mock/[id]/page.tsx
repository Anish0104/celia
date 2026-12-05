"use client";
import { use, useEffect, useState } from "react";
import { api, usd } from "@/lib/api";
import Button from "../../../_ui/Button";
import Celia from "../../../_ui/Celia";
import HeroCard from "../../../_ui/HeroCard";
import Pill from "../../../_ui/Pill";
import Row from "../../../_ui/Row";
import SectionHeader from "../../../_ui/SectionHeader";

// Mock payment page. Swipelux is not confirmed, so the payment link points here. Nothing real moves:
// "Simulate payment received" calls the demo settle helper, which logs payment_received and sends the
// outcome to the learning loop.
export default function MockPay({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const [intent, setIntent] = useState<any>(null);
  const [who, setWho] = useState<string | null>(null);
  const [outcome, setOutcome] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => { api(`/intents/${id}`).then(setIntent).catch((e) => setError(String(e?.message || e))); }, [id]);
  // intents carry customer_id only; the name is on the case
  useEffect(() => { if (intent?.case_id) api(`/cases/${intent.case_id}`).then((c: any) => setWho(c?.customer?.name || null)).catch(() => {}); }, [intent?.case_id]);

  const settle = async () => {
    setBusy(true); setError("");
    try { setOutcome(await api(`/payments/mock/${id}/settle`, { method: "POST" })); }
    catch (e: any) { setError(String(e?.message || e)); } finally { setBusy(false); }
  };

  if (error && !intent) return <div className="scr"><h1 className="title">Payment</h1><p className="red mt8">{error}</p></div>;
  if (!intent) return <div className="scr"><p className="muted">Loading…</p></div>;
  const t = intent.terms;
  const paid = outcome || intent.status === "paid";
  return (
    <div className="scr">
      <div className="between"><p className="eyebrow">Payment</p><Pill>Sandbox · no real money</Pill></div>
      <HeroCard className="mt12">
        <div className="between" style={{ alignItems: "flex-start" }}>
          <div><p className="eyebrow">Installment 1 of {t.installments}</p>
            <div className="huge mt8" style={{ fontSize: 52 }}>{usd(t.amount_each_cents)}</div>
            <p className="soft mt8">{who || intent.customer_id} · to the account on file</p></div>
          <Celia mood={paid ? "boss" : "idle"} size={56} />
        </div>
      </HeroCard>
      {!paid && <Button className="mt24" onClick={settle} disabled={busy}>{busy ? "Settling…" : "Simulate payment received"}</Button>}
      {paid && <div className="result ok"><div className="head">Payment received</div></div>}
      {outcome && <section className="mt24"><SectionHeader title="Outcome" meta="DEMO" />
        <Row label="Recovered" value={`${usd(outcome.actual.recovered_cents)} on ${outcome.actual.settled_date}`} />
        <Row label="Forecast p(on time)" value={String(outcome.forecast.p_on_time)} />
        {typeof outcome.brier === "number" && <Row label="Brier" value={outcome.brier.toFixed(4)} />}
        {outcome.trust?.limit_cents != null && <Row label="Trust limit now" value={usd(outcome.trust.limit_cents)} />}
      </section>}
      {paid && <a className="btn out mt16" href={`/verify/${id}`}>Why did this money move?</a>}
      {error && <p className="red mt8">{error}</p>}
    </div>
  );
}
