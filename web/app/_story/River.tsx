"use client";
import { useEffect, useMemo, useState } from "react";
import { usd } from "@/lib/api";

// River of Futures: each idea's simulated paths (decision.futures_preview, [day, cumulative cents])
// as thin lines, a p10–p90 ribbon and a median line, revealed left to right. Colors follow the idea.
// Series colours, validated for each theme's surface (assigned in fixed order, following the idea).
export const SERIES = {
  light: ["#257de0", "#f47230", "#00b894", "#f2a600"],
  dark: ["#338ced", "#e76624", "#00a888", "#d28e05"],
};
export const BLOCKED = { light: "#b0b0b6", dark: "#5c5c62" };

const W = 1100, H = 400, M = { l: 70, r: 270, t: 16, b: 40 };
const PW = W - M.l - M.r, PH = H - M.t - M.b;
const SAMPLES = 80;
const REVEAL_MS = 2600;

type Path = [number, number][];
const valueAt = (p: Path, day: number) => {
  let v = 0;
  for (const [d, c] of p) { if (d <= day) v = c; else break; }
  return v;
};
const quantile = (xs: number[], q: number) => {
  const s = [...xs].sort((a, b) => a - b);
  const i = (s.length - 1) * q, lo = Math.floor(i), hi = Math.ceil(i);
  return s[lo] + (s[hi] - s[lo]) * (i - lo);
};
const kUsd = (c: number) => (c === 0 ? "$0" : `$${Math.round(c / 100000)}k`);

export default function River({ decision, colorOf, blocked }: { decision: any; colorOf: (id: string) => string; blocked: string }) {
  const preview: Record<string, Path[]> = decision?.futures_preview ?? {};
  const ideas: any[] = (decision?.ideas ?? []).filter((i: any) => preview[i.idea_id]?.length);
  const [t, setT] = useState(0);
  const [hover, setHover] = useState<number | null>(null);

  const { xMax, yMax, bands } = useMemo(() => {
    const all = ideas.flatMap((i) => preview[i.idea_id]);
    const xMax = Math.max(30, ...all.flatMap((p) => p.map(([d]) => d)));
    const yMax = Math.max(1, ...all.flatMap((p) => p.map(([, c]) => c)));
    const bands: Record<string, { d: number; lo: number; mid: number; hi: number }[]> = {};
    for (const i of ideas) {
      const paths = preview[i.idea_id];
      bands[i.idea_id] = Array.from({ length: SAMPLES + 1 }, (_, k) => {
        const d = (xMax * k) / SAMPLES;
        const vs = paths.map((p) => valueAt(p, d));
        return { d, lo: quantile(vs, 0.1), mid: quantile(vs, 0.5), hi: quantile(vs, 0.9) };
      });
    }
    return { xMax, yMax, bands };
  }, [decision]); // eslint-disable-line react-hooks/exhaustive-deps

  // reveal the river left to right whenever a new decision arrives
  useEffect(() => {
    const start = Date.now();
    setT(0);
    const timer = setInterval(() => {
      const p = Math.min(1, (Date.now() - start) / REVEAL_MS);
      setT(1 - Math.pow(1 - p, 3));
      if (p >= 1) clearInterval(timer);
    }, 30);
    return () => clearInterval(timer);
  }, [decision]);

  const x = (d: number) => M.l + (d / xMax) * PW;
  const y = (c: number) => M.t + PH - (c / yMax) * PH;
  const stepPath = (p: Path) => p.reduce((s, [d, c], k) => {
    if (k === 0) return `M${x(d)},${y(c)}`;
    return `${s} H${x(d)} V${y(c)}`;
  }, "") + ` H${x(xMax)}`;
  const color = (i: any) => (i.policy?.allowed === false ? blocked : colorOf(i.idea_id));

  // direct labels at the right end, nudged apart
  const labels = ideas.map((i) => ({ i, y: y(bands[i.idea_id][SAMPLES].mid) })).sort((a, b) => a.y - b.y);
  for (let k = 1; k < labels.length; k++) labels[k].y = Math.max(labels[k].y, labels[k - 1].y + 24);

  const yTicks = Array.from({ length: 5 }, (_, k) => (yMax * k) / 4);
  const xTicks = Array.from({ length: 5 }, (_, k) => Math.round((xMax * k) / 4));
  const hoverDay = hover != null ? Math.max(0, Math.min(xMax, ((hover - M.l) / PW) * xMax)) : null;

  return (
    <div style={{ position: "relative" }}>
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img"
        aria-label="Simulated recovery paths per idea over days"
        onMouseMove={(e) => {
          const r = (e.currentTarget as SVGSVGElement).getBoundingClientRect();
          const px = ((e.clientX - r.left) / r.width) * W;
          setHover(px >= M.l && px <= M.l + PW ? px : null);
        }}
        onMouseLeave={() => setHover(null)}>
        <defs>
          <clipPath id="reveal"><rect x={M.l} y={0} width={PW * t} height={H} /></clipPath>
        </defs>
        {yTicks.map((v) => (
          <g key={v}>
            <line x1={M.l} x2={M.l + PW} y1={y(v)} y2={y(v)} stroke="var(--line)" strokeWidth={1} />
            <text x={M.l - 10} y={y(v) + 5} textAnchor="end" fontSize={15} fill="var(--muted)">{kUsd(v)}</text>
          </g>
        ))}
        {xTicks.map((d) => (
          <text key={d} x={x(d)} y={H - 12} textAnchor="middle" fontSize={15} fill="var(--muted)">day {d}</text>
        ))}
        <g clipPath="url(#reveal)">
          {ideas.map((i) => {
            const b = bands[i.idea_id], c = color(i);
            const area = `M${b.map((p) => `${x(p.d)},${y(p.hi)}`).join(" L")} L${[...b].reverse().map((p) => `${x(p.d)},${y(p.lo)}`).join(" L")} Z`;
            return (
              <g key={i.idea_id}>
                <path d={area} fill={c} opacity={0.09} />
                {preview[i.idea_id].map((p, k) => (
                  <path key={k} d={stepPath(p)} fill="none" stroke={c} strokeWidth={1} opacity={0.14} />
                ))}
                <path d={`M${b.map((p) => `${x(p.d)},${y(p.mid)}`).join(" L")}`} fill="none" stroke={c} strokeWidth={2.5}
                  strokeDasharray={i.policy?.allowed === false ? "6 5" : undefined} />
              </g>
            );
          })}
        </g>
        {t > 0.98 && labels.map(({ i, y: ly }) => (
          <g key={i.idea_id}>
            <circle cx={M.l + PW + 14} cy={ly - 5} r={5} fill={color(i)} />
            <text x={M.l + PW + 24} y={ly} fontSize={16} fill={i.policy?.allowed === false ? "var(--muted)" : "var(--text)"}>
              {i.label.length > 24 ? `${i.label.slice(0, 23)}…` : i.label}{i.policy?.allowed === false ? " ⛔" : ""}
            </text>
          </g>
        ))}
        {hoverDay != null && (
          <line x1={x(hoverDay)} x2={x(hoverDay)} y1={M.t} y2={M.t + PH} stroke="var(--muted)" strokeWidth={1} />
        )}
      </svg>
      {hoverDay != null && (
        <div className="card" style={{ position: "absolute", top: 8, boxShadow: "var(--shadow)", left: `${(x(hoverDay) / W) * 100}%`, transform: "translateX(12px)",
          padding: "8px 12px", fontSize: 14, pointerEvents: "none", whiteSpace: "nowrap" }}>
          <b>day {Math.round(hoverDay)}</b> · median recovered
          {ideas.map((i) => {
            const b = bands[i.idea_id][Math.round((hoverDay / xMax) * SAMPLES)];
            return <div key={i.idea_id}><span style={{ color: color(i) }}>●</span> {i.label}: {usd(b.mid)}</div>;
          })}
        </div>
      )}
    </div>
  );
}
