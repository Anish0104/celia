"use client";
import { useEffect, useState } from "react";
import { listIntents, mockForced, resetDemo, seedTrust, setMock, tamper, triggerEscalation } from "../_lib/client";
import { usd } from "../_lib/format";
import { clearCfo } from "../_lib/passkeys";
import { useScreenContext } from "../_ui/AppShell";

// /control (or triple-tap the capsule): presenter panel. The PIN only stops judges tapping it; it is not a secret.
const PIN = process.env.NEXT_PUBLIC_CELIA_PIN || "4471";

export default function Control() {
  const [ok, setOk] = useState(false);
  const [pin, setPin] = useState("");
  const [log, setLog] = useState<string[]>([]);
  const [mock, setM] = useState(false);
  useEffect(() => { setOk(sessionStorage.getItem("celia_presenter") === "1"); setM(mockForced()); }, []);
  useScreenContext(null, []);
  const say = (s: string) => setLog((l) => [`${new Date().toLocaleTimeString()} ${s}`, ...l].slice(0, 12));
  const run = (label: string, fn: () => Promise<string | void>) => async () => {
    try { const r = await fn(); say(`${label}: ${r ?? "ok"}`); } catch (e: any) { say(`${label} failed: ${e?.message || e}`); }
  };
  if (!ok) return (
    <form className="screen control" onSubmit={(e) => { e.preventDefault(); if (pin === PIN) { sessionStorage.setItem("celia_presenter", "1"); setOk(true); } else setPin(""); }}>
      <h1>Presenter</h1><input inputMode="numeric" value={pin} onChange={(e) => setPin(e.target.value)} placeholder="PIN" />
      <button className="primary">Open</button></form>);
  return (
    <div className="screen control">
      <h1>Presenter</h1>
      <button onClick={run("Reset demo", async () => { await resetDemo(); })}>Reset demo</button>
      <button onClick={run("Seed Act 3", async () => `limit ${usd((await seedTrust({ replay_steps: 11 })).limit_cents)}`)}>Seed Act 3 (11 steps)</button>
      <button onClick={run("Seed Act 4", async () => { const t = await seedTrust({ replay_steps: 17, stop_at_pending_promotion: true, promotion_tier: 2 });
        return `limit ${usd(t.limit_cents)}, asks ${t.pending_promotion ? usd(t.pending_promotion.proposed_ceiling_cents) : "nothing"}`; })}>Seed Act 4 (promotion to $40,000)</button>
      <button className="primary" onClick={run("Escalation", async () => `intent ${await triggerEscalation()}`)}>Trigger demo escalation</button>
      <button onClick={run("Tamper", async () => {
        const open = (await listIntents()).find((i) => i.status === "needs_approval" || i.status === "pending");
        if (!open) return "no open intent";
        const r = await tamper(open.intent_id);
        return r.mock ? `${open.intent_id} now $18,000 (mock)` : `valid ${r.valid}, hash ${String(r.hash_before).slice(0, 8)} -> ${String(r.hash_after).slice(0, 8)}`;
      })}>Tamper the open request</button>
      <label><input type="checkbox" checked={mock} style={{ width: "auto" }} onChange={(e) => { setMock(e.target.checked); setM(e.target.checked); say(`mock ${e.target.checked ? "on" : "off"} (reload)`); }} /> Mock mode</label>
      <button onClick={run("Clear CFO", async () => { clearCfo(); })}>Clear CFO on this phone</button>
      <a href="/">← Inbox</a>
      <ul className="list plain fine">{log.map((l, n) => <li key={n}>{l}</li>)}</ul>
    </div>
  );
}
