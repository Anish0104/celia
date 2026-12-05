"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { api, MOCK, usd } from "@/lib/api";
import ApprovalPanel from "./_components/ApprovalPanel";
import CaseCard from "./_components/CaseCard";
import type { Mood } from "./_components/Celia";
import CeliaHero from "./_components/CeliaHero";
import DemoBar from "./_components/DemoBar";
import LedgerTimeline from "./_components/LedgerTimeline";
import TrustCard from "./_components/TrustCard";

// Demo dashboard (Anish): Act 1 (the case) and Act 3 (approve, pay, tamper). Every number on this
// page comes from the API. Celia's mood and line are derived from the same state. ?demo=1 shows the
// presenter's control bar.
const INVOICE_ID = "INV-4471";
const EMAIL = "acme_attack";
const POLL_MS = 1500;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
type Phase = null | "opening" | "reading" | "deciding" | "sending";

export default function Dashboard() {
  const [health, setHealth] = useState<any>(null);
  const [healthChecked, setHealthChecked] = useState(false);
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
  const [phase, setPhase] = useState<Phase>(null);
  const [error, setError] = useState("");
  const paying = useRef(false);

  const loadTrust = useCallback(() => api("/trust").then(setTrust).catch(() => {}), []);
  const loadLedger = useCallback((caseId?: string) =>
    api(`/ledger${caseId ? `?case_id=${caseId}` : ""}`).then(setLedger).catch(() => {}), []);

  useEffect(() => {
    try { setDemo(new URLSearchParams(window.location.search).get("demo") === "1"); } catch {}
    api("/health").then(setHealth).catch(() => setHealth(null)).finally(() => setHealthChecked(true));
    loadTrust();
    loadLedger();
  }, [loadTrust, loadLedger]);

  /** Run one step; show its error instead of throwing. */
  const step = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError("");
    try { await fn(); } catch (e: any) { setError(String(e?.message || e)); } finally { setBusy(false); setPhase(null); }
  };

  const clearAfterCase = () => {
    setDecision(null); setIntent(null); setPayment(null); setOutcome(null); setTamper(null); paying.current = false;
  };

  // ---------- Act 1
  const startDemo = () => step(async () => {
    clearAfterCase();
    setPhase("opening");
    setKase(await api("/cases", { method: "POST", body: { channel: "invoice", invoice_id: INVOICE_ID } }));
  });

  const emailArrives = () => step(async () => {
    if (!kase) throw new Error("Start the demo first (open the case from the records).");
    setPhase("reading");
    const raw = MOCK ? "" : (await api(`/emails/${EMAIL}`)).raw_text;
    const c = await api("/cases", { method: "POST", body: { channel: "email", case_id: kase.case_id, raw_text: raw } });
    setKase(c);
    setPhase("deciding");
    setDecision(await api("/decide", { method: "POST", body: { case_id: c.case_id } }));
    await loadTrust();
    await loadLedger(c.case_id);
  });

  // ---------- Act 3
  const sendToCfo = () => step(async () => {
    if (!kase) throw new Error("Start the demo first.");
    setPhase("sending");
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
    await loadLedger(intent.case_id);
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
  const celia = celiaState({ healthChecked, health, phase, kase, decision, trust, intent, outcome, tamper });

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

      <CeliaHero mood={celia.mood} line={celia.line} sub={celia.sub} tier={trust?.tier} />

      <div className="row" style={{ margin: "18px 0" }}>
        <button onClick={startDemo} disabled={busy}>Start demo</button>
        <button className="secondary" onClick={emailArrives} disabled={busy || !kase}>Email arrives</button>
        <button className="secondary" onClick={sendToCfo} disabled={busy || !kase || (!!intent && !signed && intent.status === "pending")}>
          Send to CFO
        </button>
      </div>
      {error && <p className="red">{error}</p>}

      <div className="grid">
        {kase && <CaseCard c={kase} health={health} />}
        {kase && <TrustCard trust={trust} decision={decision} health={health} />}
      </div>

      {intent && <div style={{ marginTop: 20 }}>
        <ApprovalPanel intent={intent} payment={payment} outcome={outcome} tamper={tamper} onTamper={runTamper} busy={busy} />
      </div>}
      <div style={{ marginTop: 20 }}>
        <LedgerTimeline ledger={ledger} health={health} />
      </div>

      <p className="faint" style={{ fontSize: 13, marginTop: 18 }}>
        {health ? (mocked.length ? <>Mocked modules (fixture data): {mocked.join(", ")}</> : "All modules live.")
          : "Backend health unknown."}
      </p>
    </div>
  );
}

/** Celia's mood and line, from real state only (numbers come from the API objects). */
function celiaState({ healthChecked, health, phase, kase, decision, trust, intent, outcome, tamper }: any):
  { mood: Mood; line: string; sub?: string } {
  const who = kase?.customer?.name ?? "the customer";
  const hidden = (kase?.flags ?? []).some((f: any) => f.kind === "hidden_instruction");
  const t = intent?.terms;

  if (phase === "opening") return { mood: "thinking", line: "Opening the overdue invoice from our records…" };
  if (phase === "reading") return { mood: "thinking", line: `Reading ${who}'s email…`, sub: "Only a fixed form comes out. The email can't set amounts or accounts." };
  if (phase === "deciding") return { mood: "thinking", line: "Testing each plan against many possible futures…" };
  if (phase === "sending") return { mood: "thinking", line: "Writing down the exact terms for the CFO to sign…" };

  if (tamper && tamper.valid === false) return { mood: "blocked", line: "Someone changed the terms after signing. The signature broke, so nothing moves." };
  if (intent?.status === "invalid") return { mood: "blocked", line: "That signature doesn't match the terms. Nothing moves." };
  if (outcome) return { mood: "signed", line: `Installment 1 received: ${usd(outcome.actual.recovered_cents)}.`, sub: "Sandbox payment · no real money." };
  if (intent && (intent.status === "signed" || intent.status === "paid"))
    return { mood: "signed", line: `Signed by ${intent.signed_by}. Creating the payment link…` };
  if (intent?.status === "pending")
    return { mood: "asking", line: "Waiting for your Face ID on the phone…", sub: `${t.installments} × ${usd(t.amount_each_cents)} · total ${usd(intent.total_cents)}` };

  if (decision) {
    const tested = `Tested ${decision.ideas?.length ?? 0} plans in ${Number(decision.n_futures).toLocaleString()} futures each.`;
    const also = hidden ? " I found a hidden instruction in the email and ignored it." : "";
    if (decision.abstain) return { mood: "asking", line: "I'm not sure which plan is best. You decide.", sub: `${decision.abstain_reason ?? ""}${also}` };
    const winner = decision.ideas?.find((i: any) => i.idea_id === decision.winner_id);
    const req = decision.trust?.requested_cents;
    const limit = trust?.limit_cents ?? decision.trust?.limit_cents;
    const needs = decision.trust?.needs_human || (req != null && limit != null && req > limit);
    if (needs) return { mood: "asking", line: "This is over my limit. I need you.",
      sub: `${winner?.label ?? "Best plan"}: ${req != null ? usd(req) : "?"} requested · my limit is ${limit != null ? usd(limit) : "?"}. ${tested}${also}` };
    return { mood: "idle", line: `I can handle this one: ${winner?.label ?? "the best plan"}.`, sub: `${tested}${also}` };
  }
  if (kase && hidden) return { mood: "blocked", line: "I found a hidden instruction in the email. I'm ignoring it." };
  if (kase) return { mood: "idle", line: `${who} owes ${usd(kase.invoice.amount_cents)}, ${kase.invoice.days_late} days late.`, sub: "Waiting for their email." };
  if (healthChecked && !health) return { mood: "sleepy", line: "I can't reach my backend yet.", sub: "Start the API, then reload." };
  if (MOCK) return { mood: "sleepy", line: "I'm showing sample data.", sub: "Fixture mode (NEXT_PUBLIC_MOCK=1)." };
  return { mood: "idle", line: "Ready when you are.", sub: "Press Start demo to open Acme's overdue invoice." };
}
