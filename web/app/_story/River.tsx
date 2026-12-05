"use client";
import { useEffect, useMemo, useState } from "react";
import { useReducedMotion } from "framer-motion";
import { usd } from "@/lib/api";

// River of Futures: each idea's simulated paths (decision.futures_preview, [day, cumulative cents])
// as thin lines, a p10–p90 ribbon and a median line, revealed left to right. The least-regret
// winner is the one accent line; other plans are grey and keep their own dash (fixed on first
// sight, so a plan's dash never changes); blocked plans are faint grey. Labels are in the legend.
export type SeriesStyle = { color: string; dash?: string; width: number };
const DASHES = [undefined, "2 4", "8 4", "1 3"];
export function seriesStyle(slot: number, winner: boolean, blocked: boolean): SeriesStyle {
  if (winner) return { color: "var(--accent)", width: 2.5 };
  if (blocked) return { color: "var(--ink-unread)", dash: "6 5", width: 2 };
  return { color: "var(--ink-soft)", dash: DASHES[slot % DASHES.length], width: 2 };
}
/** A short line sample for legends. */
export function Swatch({ s }: { s: SeriesStyle }) {
  return (
    <svg className="sw" width="22" height="8" aria-hidden>
      <line x1="1" x2="21" y1="4" y2="4" stroke={s.color} strokeWidth={s.width} strokeDasharray={s.dash} strokeLinecap="round" />
    </svg>
  );
}

const W = 460, H = 280, M = { l: 44, r: 24, t: 10, b: 28 };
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

export default function River({ decision, styleOf }: { decision: any; styleOf: (idea: any) => SeriesStyle }) {
  const preview: Record<string, Path[]> = decision?.futures_preview ?? {};
  const ideas: any[] = (decision?.ideas ?? []).filter((i: any) => preview[i.idea_id]?.length);
  const [t, setT] = useState(0);
  const [hover, setHover] = useState<number | null>(null);
  const reduced = useReducedMotion();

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
    if (reduced) { setT(1); return; }
    const start = Date.now();
    setT(0);
    const timer = setInterval(() => {
      const p = Math.min(1, (Date.now() - start) / REVEAL_MS);
      setT(1 - Math.pow(1 - p, 3));
      if (p >= 1) clearInterval(timer);
    }, 30);
    return () => clearInterval(timer);
  }, [decision, reduced]);

  const x = (d: number) => M.l + (d / xMax) * PW;
  const y = (c: number) => M.t + PH - (c / yMax) * PH;
  const stepPath = (p: Path) => p.reduce((s, [d, c], k) => {
    if (k === 0) return `M${x(d)},${y(c)}`;
    return `${s} H${x(d)} V${y(c)}`;
  }, "") + ` H${x(xMax)}`;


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
            <line x1={M.l} x2={M.l + PW} y1={y(v)} y2={y(v)} stroke="var(--hair)" strokeWidth={1} />
            <text x={M.l - 10} y={y(v) + 5} textAnchor="end" fontSize={12} fill="var(--muted)">{kUsd(v)}</text>
          </g>
        ))}
        {xTicks.map((d) => (
          <text key={d} x={x(d)} y={H - 12} textAnchor="middle" fontSize={12} fill="var(--muted)">day {d}</text>
        ))}
        <g clipPath="url(#reveal)">
          {ideas.map((i) => {
            const b = bands[i.idea_id], st = styleOf(i), c = st.color;
            const area = `M${b.map((p) => `${x(p.d)},${y(p.hi)}`).join(" L")} L${[...b].reverse().map((p) => `${x(p.d)},${y(p.lo)}`).join(" L")} Z`;
            return (
              <g key={i.idea_id}>
                <path d={area} fill={c} opacity={0.07} />
                {preview[i.idea_id].map((p, k) => (
                  <path key={k} d={stepPath(p)} fill="none" stroke={c} strokeWidth={1} opacity={0.12} />
                ))}
                <path d={`M${b.map((p) => `${x(p.d)},${y(p.mid)}`).join(" L")}`} fill="none" stroke={c} strokeWidth={st.width}
                  strokeDasharray={st.dash} strokeLinecap="round" />
              </g>
            );
          })}
        </g>
        
        {hoverDay != null && (
          <line x1={x(hoverDay)} x2={x(hoverDay)} y1={M.t} y2={M.t + PH} stroke="var(--muted)" strokeWidth={1} />
        )}
      </svg>
      {hoverDay != null && (
        <div className="card" style={{ position: "absolute", top: 8, left: `${(x(hoverDay) / W) * 100}%`, transform: "translateX(12px)",
          padding: "8px 12px", fontSize: 14, pointerEvents: "none", whiteSpace: "nowrap", border: "1px solid var(--rule)", borderRadius: 10 }}>
          <b>day {Math.round(hoverDay)}</b> · median recovered
          {ideas.map((i) => {
            const idx = Math.max(0, Math.min(SAMPLES, Math.round((hoverDay / xMax) * SAMPLES)));
            const b = bands[i.idea_id]?.[idx];
            return b ? <div key={i.idea_id}><Swatch s={styleOf(i)} />{i.label}: {usd(b.mid)}</div> : null;
          })}
        </div>
      )}
    </div>
  );
}
