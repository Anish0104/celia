"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { api, ApiError, usd } from "@/lib/api";
import CalibrationChart from "./CalibrationChart";
import LimitChart, { EVENT_STYLE } from "./LimitChart";

// Act 4: earned trust (Anish). A fast-forward replay of GET /backtest: the limit climbs, the agent
// asks for a promotion, a big miss halves the limit. Every number comes from the API.
// Play seeds the LIVE trust state from the replay, stopped at the next promotion request
// (POST /trust/seed with stop_at_pending_promotion), and the animation pauses on that step, so
// "Yes" is a real POST /trust/promotion/approve.
const SEED = { replay_steps: 17, stop_at_pending_promotion: true };
const STEP_MS = 100; // 200 steps ~ 20 s at 1x
const SPEEDS = [0.5, 1, 2, 4];

export default function TrustReplay() {
  const [bt, setBt] = useState<any>(null);
  const [error, setError] = useState("");
  const [i, setI] = useState(-1);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [ask, setAsk] = useState<number | null>(null);       // step index of the promotion question
  const [seeded, setSeeded] = useState<any>(null);           // live Trust from the seed (pending promotion)
  const [pauseAt, setPauseAt] = useState(-1);                // step index where the live seed stopped
  const [seedNote, setSeedNote] = useState("");
  const [answer, setAnswer] = useState<string>("");
  const [miss, setMiss] = useState<number | null>(null);     // step index of the first big miss
  const [table, setTable] = useState(false);
  const asked = useRef(false);

  useEffect(() => { api("/backtest").then(setBt).catch((e) => setError(String(e?.message || e))); }, []);

  const steps: any[] = bt?.steps ?? [];
  const n = steps.length;
  const firstMiss = steps.findIndex((s) => s.event === "big_miss");

  const iRef = useRef(-1);
  const tick = useCallback(() => {
    const next = iRef.current + 1;
    if (next >= n) { setPlaying(false); return; }
    iRef.current = next;
    setI(next);
    if (next === pauseAt && !asked.current) { asked.current = true; setPlaying(false); setAsk(next); }
    if (next === firstMiss) setMiss(next);
  }, [n, pauseAt, firstMiss]);

  useEffect(() => {
    if (!playing) return;
    const t = setInterval(tick, STEP_MS / speed);
    return () => clearInterval(t);
  }, [playing, speed, tick]);

  /** Seed the live trust state at the next pending promotion; pause the replay on that step. */
  const seedLive = async () => {
    setSeedNote("");
    try {
      const t = await api("/trust/seed", { method: "POST", body: SEED });
      const k = t?.seeded_from?.replay_steps;
      if (t?.pending_promotion && typeof k === "number" && k >= 1) {
        setSeeded(t); setPauseAt(k - 1);  // after k outcomes = step k = index k-1
        return;
      }
      setSeedNote("Live trust was not left with a pending promotion (trust mocked?). The question below uses the recorded replay.");
    } catch (e: any) {
      setSeedNote(`Could not seed live trust (${e?.message || e}). The question below uses the recorded replay.`);
    }
    setSeeded(null);
    setPauseAt(steps.findIndex((s) => s.event === "promotion" && s.promotion?.proposed_ceiling_cents));
  };

  const restart = async () => {
    iRef.current = -1; setI(-1); setAsk(null); setAnswer(""); setMiss(null); asked.current = false;
    await seedLive();
    setPlaying(true);
  };

  const respond = async (yes: boolean) => {
    if (yes) {
      try {
        const t = await api("/trust/promotion/approve", { method: "POST", body: {} });
        setAnswer(`Approved. Live trust is now tier ${t.tier}, ceiling ${t.ceiling_cents != null ? usd(t.ceiling_cents) : "updated"}.`);
        setSeeded(null);
      } catch (e: any) {
        setAnswer(e instanceof ApiError && (e.status === 409 || e.status === 422)
          ? "Approved for this replay. (The live trust state had no pending request; the recorded replay already includes this promotion.)"
          : `Could not approve: ${e?.message || e}`);
      }
    } else {
      setAnswer(seeded
        ? `You said no. The request stays pending: live trust stays tier ${seeded.tier}, ceiling ${usd(seeded.ceiling_cents)}. (The recorded replay approved it; the line shows the replay.)`
        : "You said no. (The recorded replay approved this promotion; the line shows the replay.)");
    }
    setAsk(null);
    setPlaying(true);
  };

  if (error) return <p className="red">{error}</p>;
  if (!bt) return <p className="muted">Loading the replay…</p>;

  const cur = i >= 0 ? steps[i] : null;
  const done = i === n - 1;
  // the question's numbers: from the live seed when it worked, else from the recorded replay step
  const live = seeded?.pending_promotion;
  const rec = ask != null ? steps[ask].promotion : null;
  const promo = live
    ? { proposed: live.proposed_ceiling_cents, before: live.current_ceiling_cents, from: seeded.tier, to: live.to_tier }
    : rec ? { proposed: rec.proposed_ceiling_cents, before: rec.ceiling_before_cents, from: rec.to_tier - 1, to: rec.to_tier } : null;
  const missStep = miss != null ? steps[miss] : null;
  const missBefore = miss != null && miss > 0 ? steps[miss - 1].limit_cents : null;

  return (
    <div className="dash" style={{ marginTop: 12 }}>
      <div className="row" style={{ justifyContent: "space-between" }}>
        <div>
          <div className="label">Act 4 · Earned trust <span className="pill amber" style={{ fontSize: 12, marginLeft: 6 }}>{bt.label}</span></div>
          <p className="muted" style={{ fontSize: 14, margin: "4px 0" }}>{bt.source_note} · {bt.model} · {bt.n_replay} held-out invoices replayed</p>
        </div>
        <div className="row">
          <button onClick={() => (i === n - 1 || i === -1 ? restart() : setPlaying(!playing))} disabled={ask != null}>
            {playing ? "Pause" : i === -1 ? "Play replay" : done ? "Replay again" : "Resume"}
          </button>
          <label className="muted" style={{ fontSize: 15 }}>speed{" "}
            <select value={speed} onChange={(e) => setSpeed(Number(e.target.value))}
              style={{ fontSize: 15, background: "var(--panel)", color: "var(--text)", border: "1px solid var(--line)", borderRadius: 8, padding: 4 }}>
              {SPEEDS.map((s) => <option key={s} value={s}>{s}×</option>)}
            </select>
          </label>
        </div>
      </div>

      {ask != null && promo && (
        <div className="card" style={{ margin: "14px 0", borderColor: "var(--green)" }}>
          <h2>May I handle up to {usd(promo.proposed)}?</h2>
          <p className="muted">My forecasts have been right often enough: tier {promo.from} → {promo.to}, ceiling {usd(promo.before)} → {usd(promo.proposed)}.
            {live ? " (Live trust request, seeded from the replay.)" : " (From the recorded replay.)"}</p>
          <div className="row"><button onClick={() => respond(true)}>Yes</button>
            <button className="secondary" onClick={() => respond(false)}>No</button></div>
        </div>
      )}
      {seedNote && <p className="amber" style={{ fontSize: 15 }}>{seedNote}</p>}
      {answer && <p className="muted" style={{ fontSize: 16 }}>{answer}</p>}

      {missStep && (
        <div className="flash bad" style={{ margin: "14px 0", fontSize: 26 }}>
          Big miss: forecast was wrong, my limit is halved
          <div style={{ fontSize: 18, fontWeight: 500, marginTop: 6 }}>
            Forecast p(on time) {missStep.p_on_time}, paid late · limit {missBefore != null ? usd(missBefore) : "?"} → {usd(missStep.limit_cents)}
          </div>
        </div>
      )}

      <div className="grid" style={{ gridTemplateColumns: "minmax(0, 2fr) minmax(300px, 1fr)", marginTop: 12 }}>
        <div className="card">
          <div className="row" style={{ justifyContent: "space-between", alignItems: "flex-end" }}>
            <div>
              <div className="label">Earned limit</div>
              <div className="big" style={{ fontSize: 56 }}>{cur ? usd(cur.limit_cents) : "—"}</div>
              <div className="muted" style={{ fontSize: 15 }}>{cur ? `${cur.t} · step ${i + 1} of ${n} · tier ${cur.tier}` : `${n} steps`}</div>
            </div>
            <div className="row" style={{ fontSize: 14 }}>
              {Object.entries(EVENT_STYLE).map(([k, s]) => (
                <span key={k}><span style={{ color: s.color }}>{s.shape}</span> {s.label}</span>
              ))}
            </div>
          </div>
          <LimitChart steps={steps} upTo={i} />
          <button className="secondary" style={{ fontSize: 13, padding: "6px 10px" }} onClick={() => setTable(!table)}>
            {table ? "Hide" : "Show"} event table
          </button>
          {table && (
            <table style={{ width: "100%", fontSize: 14, marginTop: 8, borderCollapse: "collapse" }}>
              <thead><tr className="muted"><th align="left">date</th><th align="left">event</th><th align="right">limit</th><th align="right">p(on time)</th><th align="left">&nbsp;paid</th></tr></thead>
              <tbody>{steps.filter((s) => s.event !== "outcome").map((s, k) => (
                <tr key={k}><td>{s.t}</td><td>{EVENT_STYLE[s.event]?.label ?? s.event}</td><td align="right">{usd(s.limit_cents)}</td>
                  <td align="right">{s.p_on_time}</td><td>&nbsp;{s.paid_on_time ? "on time" : "late"}</td></tr>
              ))}</tbody>
            </table>
          )}
        </div>

        <div className="card">
          <div className="label">Forecast accuracy (Brier, lower is better)</div>
          <div className="row" style={{ gap: 24, margin: "6px 0 12px" }}>
            <div><div className="big">{bt.brier}</div><div className="muted" style={{ fontSize: 14 }}>our model</div></div>
            <div><div className="big muted">{bt.brier_baseline}</div><div className="muted" style={{ fontSize: 14 }}>baseline</div></div>
          </div>
          <div className="label">Calibration</div>
          <CalibrationChart bins={bt.calibration ?? []} />
          <div className="label" style={{ marginTop: 10 }}>Coverage</div>
          {bt.coverage != null
            ? <div className="big" style={{ fontSize: 30 }}>{bt.coverage}</div>
            : <p className="muted" style={{ fontSize: 14 }}>Not measured. {bt.coverage_note}</p>}
        </div>
      </div>

      {done && (
        <p style={{ fontSize: 30, fontWeight: 700, textAlign: "center", margin: "28px 0" }}>
          Trust is earned from being right about reality, not from agreeing with us.
        </p>
      )}
    </div>
  );
}
