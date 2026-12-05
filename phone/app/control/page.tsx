"use client";
import { useEffect, useState, type ReactNode } from "react";
import { mockForced, resetDemo, seedTrust, setMock, triggerEscalation } from "../_lib/client";
import { usd } from "../_lib/format";
import { clearCfo } from "../_lib/passkeys";
import Button from "../_ui/Button";
import Pill from "../_ui/Pill";
import { useScreenContext } from "../_ui/AppShell";

// /control (or triple-tap the capsule): presenter panel. The PIN only stops judges tapping it; it is not a secret.
const PIN = process.env.NEXT_PUBLIC_CELIA_PIN || "4471";

function CButton({ label, payload, onClick }: { label: string; payload: ReactNode; onClick: () => void }) {
  return <button type="button" className="cbtn" onClick={onClick}><span>{label}</span><span className="mono">{payload}</span></button>;
}

export default function Control() {
  const [ok, setOk] = useState(false);
  const [pin, setPin] = useState("");
  const [log, setLog] = useState<string[]>([]);
  const [mock, setM] = useState(false);
  useEffect(() => { setOk(sessionStorage.getItem("celia_presenter") === "1"); setM(mockForced()); }, []);
  useScreenContext(null, []);
  const say = (s: string) => setLog((l) => [`${new Date().toLocaleTimeString()} · ${s}`, ...l].slice(0, 8));
  const run = (label: string, fn: () => Promise<string | void>) => async () => {
    try { const r = await fn(); say(`${label}: ${r ?? "done"}`); } catch (e: any) { say(`${label} failed: ${e?.message || e}`); }
  };
  if (!ok) return (
    <form className="scr" onSubmit={(e) => { e.preventDefault(); if (pin === PIN) { sessionStorage.setItem("celia_presenter", "1"); setOk(true); } else setPin(""); }}>
      <p className="eyebrow">Presenter · locked</p>
      <h1 className="title mt8">Control</h1>
      <label className="label mt24" htmlFor="pin" style={{ display: "block" }}>PIN</label>
      <input id="pin" className="field mt8" inputMode="numeric" autoComplete="off" value={pin} onChange={(e) => setPin(e.target.value)} />
      <Button type="submit" className="mt16">Unlock</Button>
    </form>);
  return (
    <div className="scr">
      <div className="between"><p className="eyebrow">Presenter · unlocked</p><Pill tone="ink">PIN ✓</Pill></div>
      <h1 className="title mt8">Control</h1>
      <div className="stack mt24">
        <CButton label="Reset demo" payload="all modules" onClick={run("Reset demo", async () => { await resetDemo(); })} />
        <CButton label="Seed Act 3" payload="replay_steps 11" onClick={run("Seed Act 3", async () => `limit ${usd((await seedTrust({ replay_steps: 11 })).limit_cents)}`)} />
        <CButton label="Seed Act 4" payload={<>steps 17 · stop at promotion · tier 2</>} onClick={run("Seed Act 4", async () => {
          const t = await seedTrust({ replay_steps: 17, stop_at_pending_promotion: true, promotion_tier: 2 });
          return `limit ${usd(t.limit_cents)}, asks ${t.pending_promotion ? usd(t.pending_promotion.proposed_ceiling_cents) : "nothing"}`; })} />
        <CButton label="Trigger escalation" payload="INV-4471" onClick={run("Escalation", async () => `request ${await triggerEscalation()}`)} />
        <CButton label="Clear CFO" payload="this device" onClick={run("Clear CFO", async () => { clearCfo(); })} />
      </div>
      <label className="switch mt16">
        <span><b>Mock mode</b><span className="muted" style={{ display: "block", fontSize: 13 }}>Fixtures instead of the backend. Reloads.</span></span>
        <input type="checkbox" role="switch" checked={mock} onChange={(e) => { setMock(e.target.checked); setM(e.target.checked); window.location.reload(); }} />
        <span className="track" aria-hidden="true" />
      </label>
      <a className="btn text mt16" href="/">Back to inbox</a>
      {log.length > 0 && <div className="mt16" aria-live="polite">{log.map((l, n) => <p key={n} className="fine">{l}</p>)}</div>}
    </div>
  );
}
