"use client";
import { useId } from "react";
import { BRAND, GLOW, TINT, celiaLabel, type Mood } from "@/lib/celia";

// Celia in 2D: the same character as the 3D one (pearl blob, oval eyes, small mouth), for
// prefers-reduced-motion, no WebGL, and while the 3D version loads. Original artwork.
const INK = "#141418";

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
        <radialGradient id={`b${id}`} cx="36%" cy="28%" r="80%">
          <stop offset="0%" stopColor="#ffffff" />
          <stop offset="60%" stopColor={TINT[mood]} />
          <stop offset="100%" stopColor={dark ? "#d4cfe6" : "#e4e1ef"} />
        </radialGradient>
        <radialGradient id={`g${id}`}>
          <stop offset="0%" stopColor={GLOW[mood]} stopOpacity={dark ? 0.5 : 0.25} />
          <stop offset="100%" stopColor={GLOW[mood]} stopOpacity="0" />
        </radialGradient>
        <linearGradient id={`r${id}`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#C9B8FF" stopOpacity="0" />
          <stop offset="70%" stopColor="#C9B8FF" stopOpacity="0.35" />
          <stop offset="100%" stopColor="#9DB4F5" stopOpacity="0.6" />
        </linearGradient>
        <linearGradient id={`br${id}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="50%" stopColor={BRAND[0]} /><stop offset="80%" stopColor={BRAND[1]} /><stop offset="100%" stopColor={BRAND[2]} />
        </linearGradient>
        <radialGradient id={`s${id}`}>
          <stop offset="0%" stopColor="#281e5a" stopOpacity={dark ? 0.5 : 0.22} />
          <stop offset="100%" stopColor="#281e5a" stopOpacity="0" />
        </radialGradient>
      </defs>

      <circle cx="120" cy="130" r="112" fill={`url(#g${id})`} />
      <ellipse cx="120" cy="212" rx="62" ry="10" fill={`url(#s${id})`} />

      <g className="c2d-body" transform={lean}>
        <g transform={squash}>
          <ellipse cx="120" cy="132" rx="74" ry="64" fill={`url(#b${id})`} />
          <ellipse cx="120" cy="132" rx="74" ry="64" fill={`url(#r${id})`} />
          <ellipse cx="94" cy="98" rx="24" ry="11" fill="#fff" opacity="0.85" transform="rotate(-20 94 98)" />
          <ellipse cx="80" cy="150" rx="9" ry="5" fill="#f4a9a8" opacity="0.4" />
          <ellipse cx="160" cy="150" rx="9" ry="5" fill="#f4a9a8" opacity="0.4" />
          <Eyes mood={mood} />
          <Mouth mood={mood} />
        </g>
      </g>

      {mood === "thinking" && (
        <g className="c2d-orbit" fill={BRAND[1]}>
          <circle cx="120" cy="52" r="5" /><circle cx="186" cy="88" r="4" /><circle cx="54" cy="88" r="4" />
        </g>
      )}
      {mood === "asking" && (
        <g transform="translate(176 44)">
          <circle r="20" fill={`url(#br${id})`} />
          <path d="M-12 14 L-18 26 L-2 18 Z" fill={BRAND[1]} />
          <text y="8" textAnchor="middle" fontSize="24" fontWeight="700" fill="#fff" fontFamily="sans-serif">?</text>
        </g>
      )}
      {mood === "blocked" && (
        <g>
          <circle cx="120" cy="132" r="96" fill="#EDE7FF" fillOpacity={dark ? 0.08 : 0.3} stroke="#B9A8FF" strokeOpacity="0.8" strokeWidth="3" />
          <path d="M60 92 A80 80 0 0 1 120 52" stroke="#fff" strokeOpacity="0.85" strokeWidth="4" fill="none" strokeLinecap="round" />
        </g>
      )}
      {mood === "signed" && (
        <g className="c2d-spark">
          {[0, 60, 120, 180, 240, 300].map((a, k) => (
            <path key={a} fill={BRAND[k % 3]} transform={`rotate(${a} 120 130)`} d="M120 20 l3 8 l8 3 l-8 3 l-3 8 l-3 -8 l-8 -3 l8 -3 z" />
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
    </g>
  );
}

function Mouth({ mood }: { mood: Mood }) {
  const d = mood === "blocked" ? "M113 154 L127 154"
    : mood === "signed" ? "M110 150 Q120 161 130 150"
    : mood === "asking" ? "M116 153 Q120 157 124 153"
    : mood === "sleepy" ? "M115 153 Q120 155 125 153"
    : "M113 151 Q120 157 127 151";
  return <path d={d} fill="none" stroke={INK} strokeWidth="3" strokeLinecap="round" />;
}
