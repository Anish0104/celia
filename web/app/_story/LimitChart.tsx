"use client";
import { useRef, useState } from "react";
import { usd } from "@/lib/api";

// Limit over the replay, drawn up to the playhead. One series (no legend box: the title names it);
// event markers carry shape + label, never color alone.
export const EVENT_STYLE: Record<string, { color: string; shape: string; label: string }> = {
  promotion: { color: "var(--green)", shape: "▲", label: "promotion" },
  big_miss: { color: "var(--red)", shape: "●", label: "big miss (limit halved)" },
  halving_recovered: { color: "var(--muted)", shape: "●", label: "halving recovered" },
};

const W = 440, H = 240, L = 58, R = 8, T = 12, B = 26;

export default function LimitChart({ steps, upTo }: { steps: any[]; upTo: number }) {
  const [hover, setHover] = useState<number | null>(null);
  const svg = useRef<SVGSVGElement>(null);
  const n = steps.length;
  const max = Math.max(...steps.map((s) => s.limit_cents)) * 1.08;
  const x = (i: number) => L + (i / Math.max(n - 1, 1)) * (W - L - R);
  const y = (c: number) => T + (1 - c / max) * (H - T - B);
  const shown = steps.slice(0, upTo + 1);
  const path = shown.map((s, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(s.limit_cents).toFixed(1)}`).join(" ");
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => Math.round((max / 1.08) * f / 100000) * 100000);

  const onMove = (e: React.MouseEvent) => {
    const r = svg.current?.getBoundingClientRect();
    if (!r) return;
    const px = ((e.clientX - r.left) / r.width) * W;
    const i = Math.round(((px - L) / (W - L - R)) * (n - 1));
    setHover(i >= 0 && i <= upTo ? i : null);
  };
  const h = hover != null ? steps[hover] : null;

  return (
    <div style={{ position: "relative" }}>
      <svg ref={svg} viewBox={`0 0 ${W} ${H}`} width="100%" role="img"
        aria-label="Trust limit over the replay" onMouseMove={onMove} onMouseLeave={() => setHover(null)}>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={L} x2={W - R} y1={y(t)} y2={y(t)} stroke="var(--line)" strokeWidth={1} />
            <text x={L - 8} y={y(t) + 4} textAnchor="end" fontSize={12} fill="var(--muted)">{usd(t)}</text>
          </g>
        ))}
        <text x={L} y={H - 10} fontSize={13} fill="var(--muted)">{steps[0]?.t}</text>
        <text x={W - R} y={H - 10} fontSize={13} fill="var(--muted)" textAnchor="end">{steps[n - 1]?.t}</text>
        <defs>
          <linearGradient id="limit-grad" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stopColor="#F7B2FB" /><stop offset="55%" stopColor="#786EF1" /><stop offset="100%" stopColor="#5588FB" />
          </linearGradient>
        </defs>
        <path d={path} fill="none" stroke="url(#limit-grad)" strokeWidth={2.5} strokeLinejoin="round" strokeLinecap="round" />
        {shown.map((s, i) => {
          const st = EVENT_STYLE[s.event];
          if (!st) return null;
          if (s.event === "big_miss") return <circle key={i} cx={x(i)} cy={y(s.limit_cents)} r={5} fill="var(--red)" stroke="var(--card)" strokeWidth={2} />;
          return (
            <text key={i} x={x(i)} y={y(s.limit_cents) + 5} textAnchor="middle" fontSize={13} fill={st.color}
              stroke="var(--card)" strokeWidth={2} paintOrder="stroke">{st.shape}</text>
          );
        })}
        {upTo >= 0 && <circle cx={x(upTo)} cy={y(steps[upTo].limit_cents)} r={5} fill="#786EF1" stroke="var(--card)" strokeWidth={2} />}
        {h && (
          <line x1={x(hover!)} x2={x(hover!)} y1={T} y2={H - B} stroke="var(--muted)" strokeDasharray="3 3" />
        )}
      </svg>
      {h && (
        <div className="card" style={{ position: "absolute", top: 8, boxShadow: "var(--shadow)", left: `${Math.min(70, (x(hover!) / W) * 100)}%`,
          padding: "8px 12px", fontSize: 14, pointerEvents: "none", minWidth: 210 }}>
          <b>{h.t}</b> · step {hover! + 1}<br />
          Limit {usd(h.limit_cents)} · tier {h.tier}<br />
          Forecast p(on time) {h.p_on_time} · {h.paid_on_time ? "paid on time" : "paid late"}<br />
          Forecast score {h.brier}{EVENT_STYLE[h.event] && <><br /><span style={{ color: EVENT_STYLE[h.event].color }}>
            {EVENT_STYLE[h.event].shape}</span> {EVENT_STYLE[h.event].label}</>}
        </div>
      )}
    </div>
  );
}
