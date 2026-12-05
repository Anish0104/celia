"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { api, MOCK } from "@/lib/api";
import ApprovalPanel from "./_components/ApprovalPanel";
import CaseCard from "./_components/CaseCard";
import DemoBar from "./_components/DemoBar";
import LedgerStrip from "./_components/LedgerStrip";
import TrustCard from "./_components/TrustCard";

// Demo dashboard (Anish): Act 1 (the case) and Act 3 (approve, pay, tamper). Every number on this
// page comes from the API. ?demo=1 shows the presenter's control bar.
const INVOICE_ID = "INV-4471";
const EMAIL = "acme_attack";
const POLL_MS = 1500;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export default function Dashboard() {
  const [health, setHealth] = useState<any>(null);
  const [demo, setDemo] = useState(false);
  const [kase, setKase] = useState<any>(null);
  const [decision, setDecision] = useState<any>(null);
  const [trust, setTrust] = useState<any>(null);
  const [intent, setIntent] = useState<any>(null);
  const [payment, setPayment] = useState<any>(null);
  const [outcome, setOutcome] = useState<any>(null);
  const [tamper, setTamper] = useState<any>(null);
  const [ledger, setLedger] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const paying = useRef(false);

  const loadTrust = useCallback(() => api("/trust").then(setTrust).catch(() => {}), []);
  const loadLedger = useCallback((caseId?: string) =>
    api(`/ledger${caseId ? `?case_id=${caseId}` : ""}`).then(setLedger).catch(() => {}), []);

  useEffect(() => {
    try { setDemo(new URLSearchParams(window.location.search).get("demo") === "1"); } catch {}
    api("/health").then(setHealth).catch(() => setHealth(null));
    loadTrust();
    loadLedger();
  }, [loadTrust, loadLedger]);

  /** Run one step; show its error instead of throwing. */
  const step = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError("");
    try { await fn(); } catch (e: any) { setError(String(e?.message || e)); } finally { setBusy(false); }
  };

  const clearAfterCase = () => {
    setDecision(null); setIntent(null); setPayment(null); setOutcome(null); setTamper(null); paying.current = false;
  };

  // ---------- Act 1
  const startDemo = () => step(async () => {
    clearAfterCase();
    setKase(await api("/cases", { method: "POST", body: { channel: "invoice", invoice_id: INVOICE_ID } }));
  });

  const emailArrives = () => step(async () => {
    if (!kase) throw new Error("Start the demo first (open the case from the records).");
    const raw = MOCK ? "" : (await api(`/emails/${EMAIL}`)).raw_text;
    const c = await api("/cases", { method: "POST", body: { channel: "email", case_id: kase.case_id, raw_text: raw } });
    setKase(c);
    setDecision(await api("/decide", { method: "POST", body: { case_id: c.case_id } }));
    await loadTrust();
    await loadLedger(c.case_id);
  });

  // ---------- Act 3
  const sendToCfo = () => step(async () => {
    if (!kase) throw new Error("Start the demo first.");
    const d = decision ?? await api("/decide", { method: "POST", body: { case_id: kase.case_id } });
    setDecision(d);
    if (!d.winner_id) throw new Error("No winning plan (the engine abstained). Choose one on Futures.");
    setPayment(null); setOutcome(null); setTamper(null); paying.current = false;
    setIntent(await api("/intents", { method: "POST", body: { decision_id: d.decision_id, idea_id: d.winner_id } }));
  });

  // poll the intent until the CFO signs (or the signature is invalid)
  useEffect(() => {
    if (!intent || intent.status !== "pending" || MOCK) return;
    const id = intent.intent_id;
    const timer = setInterval(async () => {
      try {
        const now = await api(`/intents/${id}`);
        if (now.status !== "pending") setIntent(now);
      } catch {}
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [intent]);

  // once signed: payment link, then installment 1 settles (sandbox)
  useEffect(() => {
    if (intent?.status !== "signed" || paying.current) return;
    paying.current = true;
    (async () => {
      try {
        setPayment(await api(`/intents/${intent.intent_id}/pay`, { method: "POST" }));
        await sleep(1500);
        const o = await api(`/payments/mock/${intent.intent_id}/settle`, { method: "POST" });
        setOutcome(o);
        await loadTrust();
        await loadLedger(intent.case_id);
      } catch (e: any) {
        setError(String(e?.message || e));
      }
    })();
  }, [intent, loadTrust, loadLedger]);

  const runTamper = () => step(async () => {
    if (!intent) throw new Error("Send to the CFO and sign first.");
    setTamper(await api(`/intents/${intent.intent_id}/tamper-test`, { method: "POST", body: {} }));
  });

  // ---------- demo controls
  const reset = () => step(async () => {
    setKase(null);
    clearAfterCase();
    // Juvana: clears cases, outcomes and live preferences, then seeds trust for Act 3's limit
    const j = await api("/demo/juvana/reset", { method: "POST", body: { replay_steps: 10 } });
    // Anish: intents, payments and judges' submissions (passkeys are kept)
    await api("/demo/anish/reset", { method: "POST", body: {} });
    if (j?.trust) setTrust(j.trust); else await loadTrust();
    await loadLedger();
  });

  const signed = intent?.status === "signed" || intent?.status === "paid";
  const mocked = Object.entries(health?.modules ?? {}).filter(([, v]) => v === "mock").map(([k]) => k);

  return (
    <div className="dash">
      {demo && (
        <DemoBar busy={busy} onReset={reset} steps={[
          { label: "1 · Start", run: startDemo },
          { label: "1 · Email arrives", run: emailArrives, disabled: !kase },
          { label: "2 · Futures →", href: kase ? `/futures?case=${kase.case_id}` : "/futures" },
          { label: "3 · Send to CFO", run: sendToCfo, disabled: !kase },
          { label: "3 · Tamper", run: runTamper, disabled: !signed },
          { label: "4 · Trust →", href: "/trust" },
          { label: "5 · Twin →", href: "/twin" },
        ]} />
      )}

      <div className="row" style={{ margin: "16px 0" }}>
        <button onClick={startDemo} disabled={busy}>Start demo</button>
        <button className="secondary" onClick={emailArrives} disabled={busy || !kase}>Email arrives</button>
        <button className="secondary" onClick={sendToCfo} disabled={busy || !kase || (!!intent && !signed && intent.status === "pending")}>
          Send to CFO
        </button>
        {busy && <span className="muted">working…</span>}
      </div>
      {error && <p className="red">{error}</p>}

      {!kase && (
        <div className="card"><h2>Moneyverse</h2>
          <p className="muted">Press <b>Start demo</b> to open Acme&apos;s overdue invoice from the company&apos;s records.</p>
        </div>
      )}

      <div className="grid">
        {kase && <CaseCard c={kase} health={health} />}
        {kase && <TrustCard trust={trust} decision={decision} health={health} />}
      </div>

      <div style={{ marginTop: 16 }}>
        <ApprovalPanel intent={intent} payment={payment} outcome={outcome} tamper={tamper} onTamper={runTamper} busy={busy} />
      </div>
      <div style={{ marginTop: 16 }}>
        <LedgerStrip ledger={ledger} health={health} />
      </div>

      <p className="muted" style={{ fontSize: 13, marginTop: 16 }}>
        {health ? (mocked.length ? <>Mocked modules (fixture data): {mocked.join(", ")}</> : "All modules live.")
          : "Backend health unknown."}
      </p>
    </div>
  );
}
