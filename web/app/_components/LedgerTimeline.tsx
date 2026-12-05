"use client";
import { Pill } from "./labels";

// The ledger as a timeline, newest at top. Links stay green while the hash chain verifies; from the
// first bad sequence number on they turn red. Hashes show as "fingerprint ✓" (full value on hover).
const ICON: Record<string, string> = {
  case_read: "✉", flag_raised: "⚑", decision_made: "◆", policy_checked: "§", human_asked: "?",
  intent_created: "✎", intent_signed: "✓", signature_invalid: "✗", payment_link_created: "↗",
  payment_received: "$", outcome_scored: "◎", trust_changed: "▲", promotion_requested: "★",
  decision_rerun: "↻", ledger_checkpoint: "■", fallback_used: "↯",
};
const human = (type: string) => type.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());
const time = (ts?: string) => (ts ? ts.replace("T", " ").replace("Z", "").slice(0, 16) : "");

export default function LedgerTimeline({ ledger, health }: { ledger: any; health: any }) {
  const bad = ledger.verify?.first_bad_seq;
  const events = [...(ledger.events || [])].sort((a, b) => b.seq - a.seq);
  return (
    <div>
      <div className="row" style={{ gap: 6, marginTop: 8 }}>
        {health?.modules?.ledger === "real" ? <Pill>MongoDB</Pill> : <Pill>fixture</Pill>}
        {ledger.verify?.ok ? <Pill tone="green">chain verified</Pill> : <Pill tone="red">chain broken at #{bad}</Pill>}
      </div>
      <p className="muted" style={{ fontSize: 14, margin: "10px 0 4px" }}>Every step is written down in order. Change one entry and every link after it turns red.</p>
      {!events.length && <p className="muted">Nothing yet.</p>}
      <ol className="timeline">
        {events.map((e: any) => {
          const broken = bad != null && e.seq >= bad;
          return (
            <li key={e.seq} className={`tl ${broken ? "bad" : ""}`}>
              <span className="dot" aria-hidden>{ICON[e.type] ?? "•"}</span>
              <div>
                <div className="what">{human(e.type)}</div>
                <div className="meta">
                  {e.actor} · {time(e.ts)} · <span className="fingerprint" title={e.hash}>{broken ? "fingerprint ✗" : "fingerprint ✓"}</span>
                </div>
              </div>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
