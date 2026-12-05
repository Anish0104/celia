"use client";
import { usd } from "@/lib/api";
import { BLOCKED } from "./River";

// Per idea: average recovered and worst-case regret (two separate scales, never one dual axis).
// The least-regret winner is highlighted; blocked ideas are grey with the policy reason.
export default function IdeaBars({ decision, colorOf }: { decision: any; colorOf: (id: string) => string }) {
  const ideas: any[] = decision?.ideas ?? [];
  const maxRec = Math.max(1, ...ideas.map((i) => i.sim?.recovered_mean_cents ?? 0));
  const maxReg = Math.max(1, ...ideas.map((i) => i.sim?.max_regret_cents ?? 0));

  const bar = (v: number, max: number, color: string) => (
    <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
      <div style={{ flex: 1, height: 18, background: "rgba(255,255,255,.04)", borderRadius: 4 }}>
        <div style={{ width: `${(v / max) * 100}%`, height: "100%", background: color, borderRadius: 4 }} />
      </div>
      <span style={{ minWidth: 92, textAlign: "right", fontVariantNumeric: "tabular-nums" }}>{usd(v)}</span>
    </div>
  );

  return (
    <div className="card" style={{ marginTop: 16 }}>
      <div style={{ display: "grid", gridTemplateColumns: "minmax(220px, 1.1fr) 1fr 1fr", gap: "10px 24px", alignItems: "center" }}>
        <div className="label">Idea</div>
        <div className="label">Average recovered</div>
        <div className="label">Worst-case regret (lower is better)</div>
        {ideas.map((i) => {
          const blocked = i.policy?.allowed === false;
          const winner = !decision.abstain && i.idea_id === decision.winner_id;
          const c = blocked ? BLOCKED : colorOf(i.idea_id);
          return (
            <div key={i.idea_id} style={{ display: "contents" }}>
              <div style={{ padding: "8px 10px", borderRadius: 10, border: `2px solid ${winner ? "var(--green)" : "transparent"}`,
                background: winner ? "rgba(61,220,151,.08)" : undefined }}>
                <div style={{ fontWeight: 700, color: blocked ? "var(--muted)" : "var(--text)" }}>
                  <span style={{ color: c }}>●</span> {i.label}
                </div>
                {winner && <div className="green" style={{ fontSize: 15 }}>✓ least regret, the winner</div>}
                {blocked && <div className="muted" style={{ fontSize: 14 }}>
                  ⛔ blocked: {(i.policy.violations ?? []).map((v: any) => v.message || v.rule).join("; ")}</div>}
              </div>
              <div style={{ opacity: blocked ? 0.55 : 1 }}>{bar(i.sim?.recovered_mean_cents ?? 0, maxRec, c)}</div>
              <div style={{ opacity: blocked ? 0.55 : 1 }}>{bar(i.sim?.max_regret_cents ?? 0, maxReg, c)}</div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
