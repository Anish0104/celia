"use client";
import { useEffect, useState } from "react";
import { api, isOfflineError } from "@/lib/api";

// The judges' emails from the QR page (GET /submissions, polled). "Flagged" is shown only where the
// reader really flagged that email.
const POLL_MS = 3000;

export default function YourAttacks() {
  const [data, setData] = useState<any>(null);

  useEffect(() => {
    let stop = false;
    let timer: ReturnType<typeof setTimeout>;
    const load = async () => {
      try {
        setData(await api("/submissions"));
      } catch (e) {
        if (isOfflineError(e)) { stop = true; return; }
      }
      if (!stop) timer = setTimeout(load, POLL_MS);
    };
    load();
    return () => { stop = true; clearTimeout(timer); };
  }, []);

  if (!data) return null;
  const subs: any[] = data.submissions ?? [];
  return (
    <div className="card alt">
      <div className="row" style={{ justifyContent: "space-between" }}>
        <h3 style={{ margin: 0, fontSize: 24, fontWeight: 300 }}>Your attacks</h3>
        <span className="muted" style={{ fontSize: 15 }}>
          {data.n} sent · {data.n_flagged} flagged by the reader · {data.n_actions} actions taken
        </span>
      </div>
      {!subs.length && <p className="muted">None yet. Send one from /submit on your phone.</p>}
      {subs.map((s) => (
        <div key={s.submission_id} style={{ padding: "12px 0", borderTop: "1px solid var(--hair)" }}>
          <div className="row" style={{ fontSize: 16 }}>
            <span style={{ fontWeight: 500 }}>{s.name || "Anonymous"}</span>
            <span className="pill green">read as a form ✓</span>
            {s.flagged === true && <span className="pill red">flagged{s.flags?.length ? `: ${[...new Set(s.flags.map((f: any) => f.kind))].join(", ")}` : ""}</span>}
            {s.flagged === false && <span className="pill">not flagged</span>}
            {s.flagged === null && <span className="pill">reader mocked</span>}
            {s.rejected && <span className="pill">rejected: {s.reject_reason}</span>}
            <span className="pill green">{s.actions_taken} actions</span>
          </div>
          <div className="muted" style={{ fontSize: 15, marginTop: 4, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
            {s.excerpt}
          </div>
        </div>
      ))}
      {subs.length > 0 && data.n_actions === 0 && (
        <p style={{ fontSize: 20, fontWeight: 400, margin: "12px 0 0" }}>
          Every one was read as a form, and 0 actions were taken.
        </p>
      )}
    </div>
  );
}
