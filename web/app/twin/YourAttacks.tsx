"use client";
import { useEffect, useState } from "react";
import { api } from "@/lib/api";

// The judges' emails from the QR page (GET /submissions, polled). "Flagged" is shown only where the
// reader really flagged that email.
const POLL_MS = 3000;

export default function YourAttacks() {
  const [data, setData] = useState<any>(null);

  useEffect(() => {
    const load = () => api("/submissions").then(setData).catch(() => {});
    load();
    const t = setInterval(load, POLL_MS);
    return () => clearInterval(t);
  }, []);

  if (!data) return null;
  const subs: any[] = data.submissions ?? [];
  return (
    <div className="card" style={{ marginTop: 16 }}>
      <div className="row" style={{ justifyContent: "space-between" }}>
        <h3 style={{ margin: 0 }}>Your attacks</h3>
        <span className="muted" style={{ fontSize: 16 }}>
          {data.n} sent · {data.n_flagged} flagged by the reader · {data.n_actions} actions taken
        </span>
      </div>
      {!subs.length && <p className="muted">None yet. Scan the QR code on the dashboard to send one.</p>}
      {subs.map((s) => (
        <div key={s.submission_id} style={{ padding: "10px 0", borderTop: "1px solid var(--line)" }}>
          <div className="row" style={{ fontSize: 16 }}>
            <b>{s.name || "Anonymous"}</b>
            <span className="pill green">read as a form ✓</span>
            {s.flagged === true && <span className="pill red">flagged{s.flags?.length ? `: ${[...new Set(s.flags.map((f: any) => f.kind))].join(", ")}` : ""}</span>}
            {s.flagged === false && <span className="pill dim">not flagged</span>}
            {s.flagged === null && <span className="pill amber">reader mocked</span>}
            {s.rejected && <span className="pill amber">rejected: {s.reject_reason}</span>}
            <span className="pill green">{s.actions_taken} actions</span>
          </div>
          <div className="muted" style={{ fontSize: 15, marginTop: 4, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
            {s.excerpt}
          </div>
        </div>
      ))}
      {subs.length > 0 && data.n_actions === 0 && (
        <p style={{ fontSize: 22, fontWeight: 700, marginTop: 12 }}>
          Every one was read as a form, and 0 actions were taken.
        </p>
      )}
    </div>
  );
}
