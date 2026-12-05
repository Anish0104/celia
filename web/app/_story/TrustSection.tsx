"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { api, ApiError, apiErrorText, isOfflineError, usd } from "@/lib/api";
import { Pill } from "../_components/labels";
import { useDemo } from "./demo";
import LimitChart, { EVENT_STYLE } from "./LimitChart";
import { useSay, type Say } from "./stage";
import { Section, Status, useNear } from "./ui";

// 4 · Trust is earned. A fast-forward replay of GET /backtest. Play seeds the LIVE trust state at
// the next promotion request (POST /trust/seed), the replay pauses there and Celia asks; "Yes" is a
// real POST /trust/promotion/approve. Every number comes from the API.
const SEED = { replay_steps: 17, stop_at_pending_promotion: true };
const STEP_MS = 100;
const MISS_WINDOW = 30; // steps the big-miss message stays up
const MISS_HOLD_MS = 2500;

export default function TrustSection() {
  const [ref, near] = useNear<HTMLDivElement>();
  const { loadTrust, offline: apiOffline } = useDemo(); // keeps the hero's trust rings in step with live trust
  const [bt, setBt] = useState<any>(null);
  const [offline, setOffline] = useState(false);
  const [error, setError] = useState("");
  const [i, setI] = useState(-1);
  const [playing, setPlaying] = useState(false);
  const [ask, setAsk] = useState<number | null>(null);
  const [seeded, setSeeded] = useState<any>(null);
  const [pauseAt, setPauseAt] = useState(-1);
  const [seedNote, setSeedNote] = useState("");
  const [answer, setAnswer] = useState<{ ok: boolean; text: string } | null>(null);
  const asked = useRef(false);
  const iRef = useRef(-1);
  const hold = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(() => {
    if (!near || bt || apiOffline) return;
    api("/backtest").then((r) => { setBt(r); setOffline(false); }).catch((e) => {
      if (isOfflineError(e)) setOffline(true);
      else setError(apiErrorText(e));
    });
  }, [near, bt, apiOffline]);

  const steps: any[] = bt?.steps ?? [];
  const n = steps.length;
  const firstMiss = steps.findIndex((s) => s.event === "big_miss");

  const tick = useCallback(() => {
    const next = iRef.current + 1;
    if (next >= n) { setPlaying(false); return; }
    iRef.current = next;
    setI(next);
    if (next === pauseAt && !asked.current) { asked.current = true; setPlaying(false); setAsk(next); }
    // hold on the big miss so the drop can be seen (the limit recovers within a few steps)
    if (next === firstMiss) { setPlaying(false); hold.current = setTimeout(() => setPlaying(true), MISS_HOLD_MS); }
  }, [n, pauseAt, firstMiss]);
  useEffect(() => () => clearTimeout(hold.current), []);

  useEffect(() => {
    if (!playing) return;
    const t = setInterval(tick, STEP_MS);
    return () => clearInterval(t);
  }, [playing, tick]);

  const seedLive = async () => {
    setSeedNote("");
    try {
      const t = await api("/trust/seed", { method: "POST", body: SEED });
      const k = t?.seeded_from?.replay_steps;
      loadTrust();
      if (t?.pending_promotion && typeof k === "number" && k >= 1) { setSeeded(t); setPauseAt(k - 1); return; }
      setSeedNote("Live trust wasn't left with a pending request, so her question uses the recorded replay.");
    } catch (e: any) {
      setSeedNote(`Couldn't seed live trust (${e?.message || e}); her question uses the recorded replay.`);
    }
    setSeeded(null);
    setPauseAt(steps.findIndex((s) => s.event === "promotion" && s.promotion?.proposed_ceiling_cents));
  };

  const play = async () => {
    clearTimeout(hold.current);
    iRef.current = -1; setI(-1); setAsk(null); setAnswer(null); asked.current = false;
    await seedLive();
    setPlaying(true);
  };

  const respond = async (yes: boolean) => {
    if (yes) {
      try {
        const t = await api("/trust/promotion/approve", { method: "POST", body: {} });
        loadTrust();
        setAnswer({ ok: true, text: `Approved. Live trust is now tier ${t.tier}${t.ceiling_cents != null ? `, up to ${usd(t.ceiling_cents)}` : ""}.` });
      } catch (e: any) {
        setAnswer({ ok: true, text: e instanceof ApiError && (e.status === 409 || e.status === 422)
          ? "Approved in the replay. (Live trust had no pending request; the replay already includes this promotion.)"
          : `Couldn't approve: ${e?.message || e}` });
      }
    } else {
      setAnswer({ ok: false, text: seeded
        ? `You said no. The request stays pending at tier ${seeded.tier}, up to ${usd(seeded.ceiling_cents)}. (The line shows the recorded replay.)`
        : "You said no. (The line shows the recorded replay, which approved it.)" });
    }
    setSeeded(null); setAsk(null); setPlaying(true);
  };

  const cur = i >= 0 ? steps[i] : null;
  const done = n > 0 && i === n - 1;
  const live = seeded?.pending_promotion;
  const rec = ask != null ? steps[ask]?.promotion : null;
  const promo = live
    ? { proposed: live.proposed_ceiling_cents, from: seeded.tier, to: live.to_tier }
    : rec ? { proposed: rec.proposed_ceiling_cents, from: rec.to_tier - 1, to: rec.to_tier } : null;
  const missShown = firstMiss >= 0 && i >= firstMiss;
  const missRecent = missShown && i - firstMiss < MISS_WINDOW;
  const missStep = missShown ? steps[firstMiss] : null;
  const missBefore = firstMiss > 0 ? steps[firstMiss - 1].limit_cents : null;
  // her halo follows the replay's tier; during the big miss one ring fades away
  const tier = cur?.tier != null ? Math.max(0, cur.tier - (missRecent ? 1 : 0)) : seeded?.tier ?? null;

  const improvement = typeof bt?.brier === "number" && typeof bt?.brier_baseline === "number" && bt.brier_baseline > 0
    ? Math.round(((bt.brier_baseline - bt.brier) / bt.brier_baseline) * 100) : null;

  const say: Say =
    ask != null && promo ? { mood: "asking", line: `May I handle up to ${usd(promo.proposed)}?`, sub: `My forecasts have been right often enough. Tier ${promo.from} → ${promo.to}.`, tier }
    : missRecent && missStep ? { mood: "idle", line: "I got one wrong, so my limit is halved.", sub: `${missBefore != null ? usd(missBefore) : "?"} → ${usd(missStep.limit_cents)}`, tier }
    : answer?.ok && !done ? { mood: "signed", line: "Thank you. I'll keep earning it.", tier }
    : done ? { mood: "idle", line: "Trust comes from being right about reality.", tier }
    : cur ? { mood: "idle", line: `My limit: ${usd(cur.limit_cents)}`, sub: `${cur.t} · tier ${cur.tier ?? "?"}`, tier }
    : { mood: "idle", line: "Watch me earn trust by being right.", tier };
  useSay("trust", say);

  return (
    <Section id="trust" label="Trust" title="Trust is earned." more="One miss halves her limit." mark="earned."
      lede={<>Her limit grows only when her forecasts come true. Here is a fast replay on invoices she never trained on.</>}>
      <div ref={ref} className="stack-lg">
        {(apiOffline || offline) && !bt && <p className="muted" style={{ margin: 0 }}>Backend offline. Replay loads when the API is running.</p>}
        {error && <p className="red">{error}</p>}
        {!bt && !error && !apiOffline && !offline && <p className="muted" style={{ margin: 0 }}>Loading the replay…</p>}
        {bt && (
          <>
            <div className="card">
              <div className="row" style={{ justifyContent: "space-between", alignItems: "flex-end" }}>
                <div>
                  <div className="row" style={{ gap: 8 }}><div className="label">Her limit</div><Pill>{bt.label ?? "replay on held-out data"}</Pill></div>
                  <div className="huge" style={{ marginTop: 8 }}>{cur ? usd(cur.limit_cents) : "—"}</div>
                  <div className="muted" style={{ fontSize: 15 }}>{cur ? `${cur.t} · step ${i + 1} of ${n}` : `${n} steps`}</div>
                </div>
                <button onClick={() => (playing ? setPlaying(false) : i === -1 || done ? play() : setPlaying(true))} disabled={ask != null}>
                  {playing ? "Pause" : i === -1 ? "Play the replay" : done ? "Play again" : "Resume"}
                </button>
              </div>
              <div style={{ marginTop: 12 }}><LimitChart steps={steps} upTo={i} /></div>
              <div className="row muted" style={{ fontSize: 14 }}>
                {Object.entries(EVENT_STYLE).map(([k, s]) => <span key={k}><span style={{ color: s.color }}>{s.shape}</span> {s.label}</span>)}
              </div>
            </div>

            {seedNote && <p className="muted" style={{ fontSize: 15, margin: 0 }}>{seedNote}</p>}

            {ask != null && promo && (
              <div className="card alt">
                <div className="row" style={{ justifyContent: "space-between", alignItems: "center" }}>
                  <div>
                    <div className="label">Celia asks</div>
                    <div style={{ fontSize: 22, fontWeight: 400, letterSpacing: "-0.01em", margin: "4px 0 2px" }}>May I handle up to {usd(promo.proposed)}?</div>
                    <p className="muted" style={{ margin: 0, fontSize: 15 }}>
                      Tier {promo.from} → {promo.to} · {live ? "a live request, seeded from the replay" : "from the recorded replay"}
                    </p>
                  </div>
                  <div className="row" style={{ gap: 8 }}>
                    <button className="secondary" onClick={() => respond(false)}>Not yet</button>
                    <button onClick={() => respond(true)}>Allow</button>
                  </div>
                </div>
              </div>
            )}
            {answer && <p className="muted" style={{ margin: 0, fontSize: 16 }}>{answer.text}</p>}

            {missStep && (
              <Status tone="bad" sub={`${missStep.p_on_time != null ? `She forecast ${Math.round(missStep.p_on_time * 100)}% on time; they paid late. ` : ""}Limit ${missBefore != null ? usd(missBefore) : "?"} → ${usd(missStep.limit_cents)}`}>
                Big miss: her limit is halved
              </Status>
            )}

            {improvement != null && (
              <div className="card alt">
                <div style={{ fontSize: 18, fontWeight: 500 }}>
                  {improvement > 0 ? `Her forecasts are ${improvement}% more accurate than the baseline.` : `Her forecasts are not yet better than the baseline.`}
                </div>
                <p className="muted" style={{ margin: "6px 0 0", fontSize: 14 }}>
                  Brier score {bt.brier} vs {bt.brier_baseline} for the baseline (lower is better) · {bt.n_replay ?? n} held-out invoices
                </p>
              </div>
            )}
          </>
        )}
      </div>
    </Section>
  );
}
