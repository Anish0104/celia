"use client";
import { useId } from "react";
import { GLOW, RING, TINT, celiaLabel, type Mood } from "@/lib/celia";

// Celia in 2D: the same character as the 3D one (pearl blob, oval eyes, mouth, trust rings), for
// prefers-reduced-motion, no WebGL, and while the 3D version loads. Original artwork.
const INK = "#1d1d1f";

export default function CeliaSVG({ mood = "idle", tier = 0, size = 160, dark = false, still = false }: {
  mood?: Mood; tier?: number; size?: number; dark?: boolean; still?: boolean;
}) {
  const id = useId().replace(/:/g, "");
  const t = Math.max(0, Math.min(3, Math.floor(tier || 0)));
  const lean = mood === "asking" ? "rotate(7 120 190)" : undefined;
  const squash = mood === "blocked" ? "translate(120 132) scale(1.08 0.9) translate(-120 -132)" : undefined;

  return (
    <svg viewBox="0 0 240 240" width={size} height={size} role="img" aria-label={celiaLabel(mood, t)}
      className={`c2d ${still ? "" : "c2d-live"} c2d-${mood}`} style={{ overflow: "visible", display: "block" }}>
      <defs>
        <radialGradient id={`b${id}`} cx="38%" cy="30%" r="78%">
          <stop offset="0%" stopColor="#ffffff" />
          <stop offset="55%" stopColor={TINT[mood]} />
          <stop offset="100%" stopColor={dark ? "#bdbac4" : "#dcd8d2"} />
        </radialGradient>
        <radialGradient id={`g${id}`}>
          <stop offset="0%" stopColor={GLOW[mood]} stopOpacity={dark ? 0.55 : 0.28} />
          <stop offset="100%" stopColor={GLOW[mood]} stopOpacity="0" />
        </radialGradient>
        <linearGradient id={`i${id}`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#ffd6f0" stopOpacity="0.5" />
          <stop offset="50%" stopColor="#d6ecff" stopOpacity="0.4" />
          <stop offset="100%" stopColor="#e3ffe9" stopOpacity="0.45" />
        </linearGradient>
      </defs>

      <circle cx="120" cy="130" r="112" fill={`url(#g${id})`} />
      {[0, 1, 2].map((k) => (
        <ellipse key={k} cx="120" cy="130" rx={96 + k * 12} ry={26 + k * 5} fill="none" stroke={RING}
          strokeWidth="2" opacity={k < t ? 0.75 : 0} transform={`rotate(${-14 + k * 14} 120 130)`}
          className="c2d-ring" style={{ transition: "opacity .5s" }} />
      ))}
      <ellipse cx="120" cy="214" rx="54" ry="7" fill="#000" opacity={dark ? 0.35 : 0.1} />

      <g className="c2d-body" transform={lean}>
        <g transform={squash}>
          <ellipse cx="120" cy="132" rx="74" ry="64" fill={`url(#b${id})`} />
          {!dark && <ellipse cx="120" cy="132" rx="74" ry="64" fill={`url(#i${id})`} />}
          <ellipse cx="96" cy="100" rx="24" ry="11" fill="#fff" opacity="0.75" transform="rotate(-20 96 100)" />
          <ellipse cx="80" cy="150" rx="9" ry="5" fill="#f4a9a8" opacity="0.45" />
          <ellipse cx="160" cy="150" rx="9" ry="5" fill="#f4a9a8" opacity="0.45" />
          <Eyes mood={mood} />
          <Mouth mood={mood} />
        </g>
      </g>

      {mood === "thinking" && (
        <g className="c2d-orbit" fill={GLOW.thinking}>
          <circle cx="120" cy="52" r="5" /><circle cx="186" cy="88" r="4" /><circle cx="54" cy="88" r="4" />
        </g>
      )}
      {mood === "blocked" && (
        <g>
          <circle cx="120" cy="132" r="96" fill="#ffffff" fillOpacity={dark ? 0.06 : 0.25} stroke="#ff6961" strokeOpacity="0.55" strokeWidth="3" />
          <path d="M60 92 A80 80 0 0 1 120 52" stroke="#fff" strokeOpacity="0.8" strokeWidth="4" fill="none" strokeLinecap="round" />
        </g>
      )}
      {mood === "signed" && (
        <g fill={GLOW.signed} className="c2d-spark">
          {[0, 60, 120, 180, 240, 300].map((a) => (
            <path key={a} transform={`rotate(${a} 120 130)`} d="M120 20 l3 8 l8 3 l-8 3 l-3 8 l-3 -8 l-8 -3 l8 -3 z" />
          ))}
        </g>
      )}
    </svg>
  );
}

function Eyes({ mood }: { mood: Mood }) {
  if (mood === "signed") {
    return (
      <g fill="none" stroke={INK} strokeWidth="5" strokeLinecap="round">
        <path d="M88 124 Q98 108 108 124" /><path d="M132 124 Q142 108 152 124" />
      </g>
    );
  }
  const ry = mood === "asking" ? 15 : mood === "sleepy" ? 6 : mood === "blocked" ? 11 : 13;
  const cy = mood === "sleepy" ? 124 : 118;
  const dx = mood === "thinking" ? -4 : 0, dy = mood === "thinking" ? -5 : 0;
  return (
    <g className="c2d-eyes" transform={`translate(${dx} ${dy})`}>
      {[98, 142].map((cx) => (
        <g key={cx}>
          <ellipse cx={cx} cy={cy} rx="9.5" ry={ry} fill={INK} />
          {mood !== "sleepy" && <ellipse cx={cx - 3} cy={cy - ry / 2.4} rx="3" ry="3.6" fill="#fff" />}
        </g>
      ))}
      {mood === "blocked" && (
        <g stroke={INK} strokeWidth="4" strokeLinecap="round"><path d="M86 98 L108 104" /><path d="M154 98 L132 104" /></g>
      )}
    </g>
  );
}

function Mouth({ mood }: { mood: Mood }) {
  const d = mood === "blocked" ? "M110 156 L130 156"
    : mood === "signed" ? "M106 150 Q120 166 134 150"
    : mood === "asking" ? "M114 154 Q120 160 126 154"
    : mood === "sleepy" ? "M114 154 Q120 157 126 154"
    : "M110 152 Q120 160 130 152";
  return <path d={d} fill="none" stroke={INK} strokeWidth="3.4" strokeLinecap="round" />;
}
