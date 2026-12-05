"use client";
import { useState } from "react";
import { Pill } from "./labels";

// The activity log IS the ledger (GET /ledger): a vertical timeline, newest at top. Links are green
// while the hash chain verifies; from the first bad sequence number on, they turn red.
const ICON: Record<string, string> = {
  case_read: "✉", flag_raised: "⚑", decision_made: "◆", policy_checked: "§", human_asked: "?",
  intent_created: "✎", intent_signed: "✓", signature_invalid: "✗", payment_link_created: "↗",
  payment_received: "$", outcome_scored: "◎", trust_changed: "▲", promotion_requested: "★",
  decision_rerun: "↻", ledger_checkpoint: "■", fallback_used: "↯",
};
const SHOWN = 8;

const human = (type: string) => type.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());
const time = (ts?: string) => (ts ? ts.replace("T", " ").replace("Z", " UTC").slice(0, 23) : "");

export default function LedgerTimeline({ ledger, health }: { ledger: any; health: any }) {
  const [all, setAll] = useState(false);
  if (!ledger) return null;
  const real = health?.modules?.ledger === "real";
  const bad = ledger.verify?.first_bad_seq;
  const events = [...(ledger.events || [])].sort((a, b) => b.seq - a.seq);
  const shown = all ? events : events.slice(0, SHOWN);
  return (
    <div className="card">
      <div className="row" style={{ justifyContent: "space-between" }}>
        <h3 style={{ margin: 0 }}>Activity</h3>
        <div className="row" style={{ gap: 6 }}>
          {real ? <Pill>ledger · MongoDB</Pill> : <Pill dim>fixture · ledger mocked</Pill>}
          {ledger.verify?.ok ? <Pill tone="green">chain verified</Pill> : <Pill tone="red">chain broken at #{bad}</Pill>}
        </div>
      </div>
      <p className="muted" style={{ fontSize: 15, margin: "4px 0 10px" }}>
        Every step is written to a hash-chained ledger. Change one entry and every link after it turns red.
      </p>
      {!events.length && <p className="muted">No events yet.</p>}
      <ol className="timeline">
        {shown.map((e: any) => {
          const broken = bad != null && e.seq >= bad;
          return (
            <li key={e.seq} className={`tl ${broken ? "bad" : ""}`}>
              <span className="dot" aria-hidden>{ICON[e.type] ?? "•"}</span>
              <div>
                <div className="what">{human(e.type)}{broken && <span className="red"> · hash mismatch</span>}</div>
                <div className="meta">#{e.seq} · {e.actor} · {time(e.ts)}{e.case_id ? ` · ${e.case_id}` : ""}</div>
              </div>
              <span className="mono faint" title={e.hash}>{(e.hash || "").slice(0, 10)}</span>
            </li>
          );
        })}
      </ol>
      {events.length > SHOWN && (
        <button className="secondary" style={{ fontSize: 14, padding: "8px 12px" }} onClick={() => setAll(!all)}>
          {all ? "Show fewer" : `Show all ${events.length}`}
        </button>
      )}
    </div>
  );
}
