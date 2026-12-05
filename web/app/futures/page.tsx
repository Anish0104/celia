"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "@/lib/api";
import { useTrustTier } from "@/lib/useTrustTier";
import Celia from "../_components/Celia";
import { Pill } from "../_components/labels";
import IdeaBars from "./IdeaBars";
import River, { SERIES } from "./River";

// Act 2 (Anish): the futures. Everything comes from POST /decide (Navneet). With the decision engine
// mocked the backend returns its fixtures; with MOCK_DECISION=0 the same page shows the real engine.
const DEFAULT_CASE = "case_4471";
const DEBOUNCE_MS = 300;

export default function Futures() {
  const [caseId, setCaseId] = useState(DEFAULT_CASE);
  const [decision, setDecision] = useState<any>(null);
  const [pDefault, setPDefault] = useState<number | null>(null); // null = the engine's own assumption
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const slots = useRef<Record<string, string>>({}); // idea_id -> color, fixed on first sight
  const seq = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const tier = useTrustTier();

  const colorOf = useCallback((id: string) => {
    if (!slots.current[id]) slots.current[id] = SERIES[Object.keys(slots.current).length % SERIES.length];
    return slots.current[id];
  }, []);

  const decide = useCallback(async (cid: string, p: number | null) => {
    const mine = ++seq.current;
    setBusy(true); setError("");
    try {
      const body: any = { case_id: cid };
      if (p != null) body.assumptions = { p_default: p };
      const d = await api("/decide", { method: "POST", body });
      if (mine === seq.current) setDecision(d);
    } catch (e: any) {
      if (mine === seq.current) setError(String(e?.message || e));
    } finally {
      if (mine === seq.current) setBusy(false);
    }
  }, []);

  useEffect(() => {
    let cid = DEFAULT_CASE;
    try { cid = new URLSearchParams(window.location.search).get("case") || DEFAULT_CASE; } catch {}
    if (cid.includes("_judge_")) cid = DEFAULT_CASE; // judges' QR cases are never the demo case
    setCaseId(cid);
    decide(cid, null);
  }, [decide]);

  const onSlide = (v: number) => {
    setPDefault(v);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => decide(caseId, v), DEBOUNCE_MS);
  };

  if (error && !decision) return <p className="red">{error}</p>;
  if (!decision) return <p className="muted">Running the futures…</p>;

  (decision.ideas ?? []).forEach((i: any) => colorOf(i.idea_id));
  const ranOnArchil = /archil/i.test(String(decision.ran_on ?? ""));
  const counts = `${Number(decision.n_futures).toLocaleString()} futures × ${decision.n_worlds} worlds`;
  const labelOf = (id: string) => decision.ideas?.find((i: any) => i.idea_id === id)?.label ?? id;
  const winner = decision.ideas?.find((i: any) => i.idea_id === decision.winner_id);
  const kq = decision.key_question;
  const shownP = pDefault ?? decision.assumptions?.p_default ?? null;

  return (
    <div className="dash" style={{ marginTop: 12 }}>
      <div className="row" style={{ justifyContent: "space-between" }}>
        <div>
          <div className="label">Act 2 · The futures
            {decision.model_version === "fixture" && <Pill dim>fixture · decision mocked</Pill>}
          </div>
          <h2 style={{ marginTop: 6 }}>{ranOnArchil ? `${counts} · run on Archil` : counts}</h2>
          <p className="muted" style={{ margin: 0, fontSize: 15 }}>
            {decision.ideas?.length} ideas · case {decision.case_id} · {decision.model_version}
            {decision.futures_preview ? " · showing up to 50 sample paths per idea" : ""}
          </p>
        </div>
        <div className="row" style={{ gap: 10, flexWrap: "nowrap" }}>
          <span className="muted" style={{ fontSize: 16, textAlign: "right" }}>
            {busy ? "Re-running the futures…" : decision.abstain ? "I'm not sure." : winner ? `I'd pick: ${winner.label}` : ""}
          </span>
          <Celia mood={busy ? "thinking" : decision.abstain ? "asking" : "idle"} tier={tier} size={96} />
        </div>
      </div>
      {error && <p className="red">{error}</p>}

      <div className="card" style={{ marginTop: 12 }}>
        <div className="row" style={{ fontSize: 16, marginBottom: 4 }}>
          {(decision.ideas ?? []).map((i: any) => (
            <span key={i.idea_id} style={{ marginRight: 14, color: i.policy?.allowed === false ? "var(--muted)" : "var(--text)" }}>
              <span style={{ color: i.policy?.allowed === false ? "#5c626c" : colorOf(i.idea_id) }}>●</span> {i.label}
            </span>
          ))}
          <span className="muted" style={{ fontSize: 14 }}>cumulative recovered over days · band = middle 80% of futures</span>
        </div>
        {decision.futures_preview
          ? <River decision={decision} colorOf={colorOf} />
          : <p className="muted">This decision has no futures_preview to draw.</p>}
      </div>

      <IdeaBars decision={decision} colorOf={colorOf} />

      <div className="card" style={{ marginTop: 16 }}>
        <div className="row" style={{ justifyContent: "space-between" }}>
          <div className="label">Risk: chance Acme defaults</div>
          <div style={{ fontSize: 24, fontWeight: 700 }}>{shownP != null ? `${Math.round(shownP * 100)}%` : "engine default"}</div>
        </div>
        <input type="range" min={0} max={0.3} step={0.01} value={shownP ?? 0.05}
          onChange={(e) => onSlide(Number(e.target.value))}
          aria-label="Probability that Acme defaults" style={{ width: "100%", accentColor: "var(--amber)", height: 28 }} />
        <div className="row muted" style={{ justifyContent: "space-between", fontSize: 14 }}><span>0%</span><span>30%</span></div>
      </div>

      {decision.abstain ? (
        <div className="flash ask" style={{ marginTop: 16 }}>
          Now I&apos;m not sure. You decide.
          {decision.abstain_reason && <div style={{ fontSize: 18, fontWeight: 500, marginTop: 6 }}>{decision.abstain_reason}</div>}
        </div>
      ) : winner && (
        <p style={{ fontSize: 26, marginTop: 16 }}>
          Least regret: <b className="green">{winner.label}</b>
          {decision.explanation && <span className="muted" style={{ display: "block", fontSize: 17 }}>{decision.explanation}</span>}
        </p>
      )}

      {decision.abstain && kq?.text && (
        <div className="card" style={{ marginTop: 16, borderColor: "var(--amber)" }}>
          <div className="label">The one question that decides it</div>
          <div style={{ fontSize: 40, fontWeight: 800, margin: "8px 0" }}>{kq.text}</div>
          <div style={{ fontSize: 24 }}>
            If yes → <b>{labelOf(kq.if_yes)}</b>, if no → <b>{labelOf(kq.if_no)}</b>
          </div>
          {kq.flips_at != null && <div className="muted" style={{ fontSize: 15 }}>{kq.assumption} flips the winner at {kq.flips_at}</div>}
        </div>
      )}
    </div>
  );
}
