"use client";
import { useState } from "react";

// Predicted vs observed on-time rate per bin, with the perfect-calibration diagonal.
const S = 300, P = 40;

export default function CalibrationChart({ bins }: { bins: any[] }) {
  const [hover, setHover] = useState<number | null>(null);
  const px = (v: number) => P + v * (S - 2 * P);
  const py = (v: number) => S - P - v * (S - 2 * P);
  const line = bins.map((b, i) => `${i ? "L" : "M"}${px(b.predicted)},${py(b.observed)}`).join(" ");
  return (
    <div style={{ position: "relative", maxWidth: 360 }}>
      <svg viewBox={`0 0 ${S} ${S}`} width="100%" role="img" aria-label="Calibration: predicted vs observed">
        {[0, 0.5, 1].map((v) => (
          <g key={v}>
            <line x1={px(0)} x2={px(1)} y1={py(v)} y2={py(v)} stroke="var(--line)" />
            <text x={P - 6} y={py(v) + 4} fontSize={11} fill="var(--muted)" textAnchor="end">{v}</text>
            <text x={px(v)} y={S - P + 16} fontSize={11} fill="var(--muted)" textAnchor="middle">{v}</text>
          </g>
        ))}
        <line x1={px(0)} y1={py(0)} x2={px(1)} y2={py(1)} stroke="var(--muted)" strokeDasharray="4 4" />
        <text x={px(0.62)} y={py(0.7)} fontSize={11} fill="var(--muted)" transform={`rotate(-45 ${px(0.62)} ${py(0.7)})`}>perfect</text>
        <path d={line} fill="none" stroke="var(--blue)" strokeWidth={2} />
        {bins.map((b, i) => (
          <circle key={b.bin} cx={px(b.predicted)} cy={py(b.observed)} r={hover === i ? 7 : 5} fill="var(--blue)"
            stroke="var(--panel)" strokeWidth={2} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)}
            style={{ cursor: "default" }} />
        ))}
        <text x={S / 2} y={S - 6} fontSize={12} fill="var(--muted)" textAnchor="middle">predicted p(on time)</text>
        <text x={12} y={S / 2} fontSize={12} fill="var(--muted)" textAnchor="middle" transform={`rotate(-90 12 ${S / 2})`}>observed</text>
      </svg>
      {hover != null && (
        <div className="card" style={{ position: "absolute", top: 4, right: 4, padding: "6px 10px", fontSize: 13 }}>
          bin {bins[hover].bin} · n {bins[hover].n}<br />predicted {bins[hover].predicted} · observed {bins[hover].observed}
        </div>
      )}
    </div>
  );
}
