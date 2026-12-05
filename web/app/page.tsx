"use client";
import { useEffect, useState } from "react";
import { api, usd } from "@/lib/api";

// Dashboard skeleton (Anish). Wired to fixtures; replace the placeholder UI.
export default function Dashboard() {
  const [c, setC] = useState<any>(null);
  const [d, setD] = useState<any>(null);
  const [l, setL] = useState<any>(null);
  useEffect(() => {
    // case, then You.com news + Cognee memory on top (each falls back to fixture context on its own)
    api("/cases/case_4471")
      .then((c) => { setC(c); return api("/context/enrich", { method: "POST", body: { case: c } }); })
      .then(setC)
      .catch(() => {});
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
        {c.customer.history && (
          <p className="muted">
            History: {c.customer.history.invoices} invoices · avg {c.customer.history.avg_days_late} days late ·{" "}
            {c.customer.history.disputes} disputes{" "}
            <span className="pill" style={{ fontSize: 11 }}>IBM sample AR data</span>
          </p>
        )}
        {c.flags.map((f: any, i: number) => <p key={i} className="red">⚑ {f.kind}: “{f.excerpt}”</p>)}
        <ContextPanel ctx={c.context} />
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

// News and memory on the case card. Labels say where each item really came from: "You.com" /
// "Cognee" only when the backend says so, otherwise "fixture".
function ContextPanel({ ctx }: { ctx: any }) {
  if (!ctx) return null;
  const news = ctx.news || [];
  const memorySource = ctx.memory_source === "cognee" ? "Cognee" : "fixture";
  const tag = { fontSize: 11, marginLeft: 6 } as const;
  return (
    <>
      <h4 style={{ marginBottom: 6 }}>News</h4>
      {news.some((n: any) => n.kind === "industry") && (
        <p className="muted" style={{ fontSize: 12, marginTop: 0 }}>Industry news: this demo customer is fictional.</p>
      )}
      {news.map((n: any, i: number) => (
        <p key={i} style={{ margin: "4px 0" }}>
          <a href={n.url} target="_blank" rel="noreferrer">{n.title}</a>
          {n.published && <span className="muted" style={tag}>{n.published}</span>}
          <span className={n.source === "you.com" ? "pill" : "pill muted"} style={tag}>
            {n.source === "you.com" ? "You.com" : "fixture"}
          </span>
          {n.kind === "industry" && <span className="pill amber" style={tag}>industry</span>}
        </p>
      ))}
      <h4 style={{ marginBottom: 6 }}>
        Memory <span className={memorySource === "Cognee" ? "pill" : "pill muted"} style={tag}>{memorySource}</span>
      </h4>
      {(ctx.memory || []).map((m: string, i: number) => <p key={i} className="muted" style={{ margin: "4px 0" }}>· {m}</p>)}
    </>
  );
}
