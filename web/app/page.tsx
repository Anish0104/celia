"use client";
import { useEffect, useState } from "react";
import { api, usd } from "@/lib/api";

// Dashboard skeleton (Anish). Wired to fixtures; replace the placeholder UI.
export default function Dashboard() {
  const [c, setC] = useState<any>(null);
  const [d, setD] = useState<any>(null);
  const [l, setL] = useState<any>(null);
  useEffect(() => {
    api("/cases/case_4471").then(setC);
    api("/decide", { method: "POST", body: { case_id: "case_4471" } }).then(setD);
    api("/ledger").then(setL);
  }, []);
  if (!c || !d || !l) return <p className="muted">Loading…</p>;
  return (
    <div className="grid" style={{ marginTop: 20 }}>
      <div className="card">
        <h3>Case · {c.customer.name}</h3>
        <p>{c.invoice.id} · {usd(c.invoice.amount_cents)} · {c.invoice.days_late} days late</p>
        <p className="muted">Request: {c.request.type}</p>
        {c.flags.map((f: any, i: number) => <p key={i} className="red">⚑ {f.kind}: “{f.excerpt}”</p>)}
      </div>
      <div className="card">
        <h3>Decision</h3>
        {d.ideas.map((i: any) => (
          <p key={i.idea_id} className={i.idea_id === d.winner_id ? "green" : i.policy?.allowed ? "" : "red"}>
            {i.label} · avg {usd(i.sim.recovered_mean_cents)} · worst regret {usd(i.sim.max_regret_cents)}
            {i.policy && !i.policy.allowed ? " · blocked" : ""}
          </p>
        ))}
        {d.abstain ? <p className="amber">I&apos;m not sure. You decide.</p> : null}
        <p className="muted">{d.explanation}</p>
        <p className={d.trust.needs_human ? "amber" : "green"}>
          Limit {usd(d.trust.limit_cents)} vs {usd(d.trust.requested_cents)} → {d.trust.needs_human ? "ask the human" : "auto co-sign"}
        </p>
      </div>
      <div className="card">
        <h3>Ledger</h3>
        {l.events.map((e: any) => (
          <p key={e.seq} className={l.verify.first_bad_seq && e.seq >= l.verify.first_bad_seq ? "red" : "green"}>
            #{e.seq} {e.type} <span className="muted">{e.hash.slice(0, 8)}</span>
          </p>
        ))}
      </div>
    </div>
  );
}
