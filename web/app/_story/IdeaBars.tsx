"use client";
import { usd } from "@/lib/api";
import { Swatch, type SeriesStyle } from "./River";

// Per idea: average recovered and worst-case regret (two separate scales, never one dual axis).
// Thin 6px bars: the least-regret winner in the accent, the others unread grey. Blocked ideas carry
// the policy reason.
export default function IdeaBars({ decision, styleOf }: { decision: any; styleOf: (idea: any) => SeriesStyle }) {
  const ideas: any[] = decision?.ideas ?? [];
  const maxRec = Math.max(1, ...ideas.map((i) => i.sim?.recovered_mean_cents ?? 0));
  const maxReg = Math.max(1, ...ideas.map((i) => i.sim?.max_regret_cents ?? 0));

  const bar = (v: number, max: number, color: string) => (
    <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
      <div style={{ flex: 1, height: 6, background: "var(--hair)", borderRadius: 3 }}>
        <div style={{ width: `${(v / max) * 100}%`, height: "100%", background: color, borderRadius: 3 }} />
      </div>
      <span style={{ minWidth: 88, textAlign: "right", fontSize: 15, fontVariantNumeric: "tabular-nums" }}>{usd(v)}</span>
    </div>
  );

  return (
    <div className="card alt">
      <div className="ideabars">
        <div className="label d-only">Plan</div>
        <div className="label d-only">Average recovered</div>
        <div className="label d-only">Worst-case regret (lower is better)</div>
        {ideas.map((i, k) => {
          const blocked = i.policy?.allowed === false;
          const winner = !decision.abstain && i.idea_id === decision.winner_id;
          const fill = winner ? "var(--accent)" : "var(--ink-unread)";
          return (
            <div key={i.idea_id} style={{ display: "contents" }}>
              <div style={{ padding: k ? "12px 0 0" : "4px 0 0", borderTop: k ? "1px solid var(--hair)" : 0, marginTop: k ? 6 : 0 }}>
                <div className="row" style={{ gap: 8, fontSize: 16, fontWeight: 500, color: blocked ? "var(--ink-soft)" : "var(--ink)" }}>
                  <Swatch s={styleOf(i)} />{i.label}
                  {winner && <span className="pill green">least regret</span>}
                </div>
                {blocked && <div className="muted" style={{ fontSize: 14 }}>
                  Blocked by a rule: {(i.policy.violations ?? []).map((v: any) => v.message || v.rule).join("; ")}</div>}
              </div>
              <div><span className="label m-only">Average recovered</span>{bar(i.sim?.recovered_mean_cents ?? 0, maxRec, fill)}</div>
              <div><span className="label m-only">Worst-case regret (lower is better)</span>{bar(i.sim?.max_regret_cents ?? 0, maxReg, fill)}</div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
