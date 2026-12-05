"use client";
import { usd } from "@/lib/api";

// Per idea: average recovered and worst-case regret (two separate scales, never one dual axis).
// The least-regret winner is highlighted; blocked ideas are grey with the policy reason.
export default function IdeaBars({ decision, colorOf, blocked: grey }: { decision: any; colorOf: (id: string) => string; blocked: string }) {
  const ideas: any[] = decision?.ideas ?? [];
  const maxRec = Math.max(1, ...ideas.map((i) => i.sim?.recovered_mean_cents ?? 0));
  const maxReg = Math.max(1, ...ideas.map((i) => i.sim?.max_regret_cents ?? 0));

  const bar = (v: number, max: number, color: string) => (
    <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
      <div style={{ flex: 1, height: 10, background: "var(--bg-alt)", borderRadius: 6 }}>
        <div style={{ width: `${(v / max) * 100}%`, height: "100%", background: color, borderRadius: 6 }} />
      </div>
      <span style={{ minWidth: 92, textAlign: "right", fontVariantNumeric: "tabular-nums" }}>{usd(v)}</span>
    </div>
  );

  return (
    <div className="card">
      <div className="ideabars">
        <div className="label d-only">Plan</div>
        <div className="label d-only">Average recovered</div>
        <div className="label d-only">Worst-case regret (lower is better)</div>
        {ideas.map((i) => {
          const blocked = i.policy?.allowed === false;
          const winner = !decision.abstain && i.idea_id === decision.winner_id;
          const c = blocked ? grey : colorOf(i.idea_id);
          const fill = winner ? "var(--brand-x)" : "var(--bar-other)";
          return (
            <div key={i.idea_id} style={{ display: "contents" }}>
              <div style={{ padding: "12px 0 0", borderTop: "1px dashed var(--line)", marginTop: 4 }}>
                <div className="row" style={{ gap: 8, fontSize: 14, fontWeight: 600, color: blocked ? "var(--muted)" : "var(--text)" }}>
                  <span style={{ color: c }} aria-hidden>●</span> {i.label}
                  {winner && <span className="pill green">least regret</span>}
                </div>
                {blocked && <div className="muted" style={{ fontSize: 13 }}>
                  Blocked by a rule: {(i.policy.violations ?? []).map((v: any) => v.message || v.rule).join("; ")}</div>}
              </div>
              <div style={{ opacity: blocked ? 0.55 : 1 }}><span className="label m-only">Average recovered</span>{bar(i.sim?.recovered_mean_cents ?? 0, maxRec, fill)}</div>
              <div style={{ opacity: blocked ? 0.55 : 1 }}><span className="label m-only">Worst-case regret (lower is better)</span>{bar(i.sim?.max_regret_cents ?? 0, maxReg, fill)}</div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
