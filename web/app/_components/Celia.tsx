"use client";
import { useId } from "react";

// Celia, the product's mascot: a soft, round pebble with a sprout on her head. Original artwork,
// drawn in SVG; motion lives in globals.css (".celia" keyframes) and stops under
// prefers-reduced-motion.
//   mood: what she is doing (set from real demo state by the page that shows her)
//   tier: the trust tier from GET /trust; the sprout grows with it (0 seed, 1 sprout, 2 plant, 3+ flower)
//   dropLeaf: a leaf droops and falls (trust halved after a big miss)
export type Mood = "idle" | "thinking" | "asking" | "blocked" | "signed" | "sleepy";

const MOOD_TEXT: Record<Mood, string> = {
  idle: "calm and watching",
  thinking: "thinking it through",
  asking: "asking for your approval",
  blocked: "blocking an unsafe action with her shield",
  signed: "happy, the plan was signed",
  sleepy: "resting",
};
const SPROUT_TEXT = ["a seed", "a small sprout", "a little plant with three leaves", "a tiny flower"];
const GLOW: Partial<Record<Mood, string>> = { asking: "#f2b84b", blocked: "#ff6b6b", signed: "#5fd39a" };
const INK = "#2b2420";

export default function Celia({ mood = "idle", tier = 1, size = 160, dropLeaf = false, still = false, className = "" }: {
  mood?: Mood; tier?: number | null; size?: number; dropLeaf?: boolean; still?: boolean; className?: string;
}) {
  const id = useId().replace(/:/g, "");
  const t = Math.max(0, Math.min(3, Math.floor(tier ?? 0)));
  const glow = GLOW[mood];
  const label = `Celia, ${MOOD_TEXT[mood]}. Her sprout is ${SPROUT_TEXT[t]}${dropLeaf ? ", and a leaf is falling" : ""}.`;

  return (
    <svg viewBox="0 0 240 220" width={size} height={(size * 220) / 240} role="img" aria-label={label}
      className={`celia celia-${mood} ${still ? "celia-still" : ""} ${className}`}>
      <defs>
        <radialGradient id={`body${id}`} cx="40%" cy="32%" r="75%">
          <stop offset="0%" stopColor="#fffdf8" />
          <stop offset="60%" stopColor="#f6eee2" />
          <stop offset="100%" stopColor="#e4d6c3" />
        </radialGradient>
        {glow && (
          <radialGradient id={`glow${id}`}>
            <stop offset="0%" stopColor={glow} stopOpacity="0.55" />
            <stop offset="100%" stopColor={glow} stopOpacity="0" />
          </radialGradient>
        )}
        <linearGradient id={`shield${id}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#ff8f86" />
          <stop offset="100%" stopColor="#d9463f" />
        </linearGradient>
      </defs>

      {glow && <ellipse className="celia-glow" cx="120" cy="138" rx="112" ry="92" fill={`url(#glow${id})`} />}
      <ellipse cx="120" cy="204" rx="58" ry="7" fill="#000" opacity="0.28" className="celia-shadow" />

      <g className="celia-bob">
        <Sprout tier={t} dropLeaf={dropLeaf} />
        <ellipse cx="120" cy="140" rx="72" ry="60" fill={`url(#body${id})`} />
        <ellipse cx="98" cy="108" rx="26" ry="12" fill="#fff" opacity="0.55" transform="rotate(-18 98 108)" />

        <Eyes mood={mood} />
        <ellipse cx="78" cy="154" rx="10" ry="6" fill="#f2a7a0" opacity="0.65" />
        <ellipse cx="162" cy="154" rx="10" ry="6" fill="#f2a7a0" opacity="0.65" />
        <Mouth mood={mood} />

        {mood === "asking" && (
          <g className="celia-card">
            <g transform="rotate(-10 196 92)">
              <rect x="174" y="72" width="44" height="34" rx="6" fill="#fffaf1" stroke="#e5d3b8" strokeWidth="1.5" />
              <rect x="181" y="81" width="22" height="3.5" rx="1.75" fill="#d9c4a4" />
              <rect x="181" y="89" width="30" height="3.5" rx="1.75" fill="#d9c4a4" />
              <rect x="181" y="97" width="16" height="3.5" rx="1.75" fill="#f2b84b" />
            </g>
            <ellipse cx="180" cy="112" rx="10" ry="8" fill="#efe4d4" stroke="#e0d0b9" strokeWidth="1" />
          </g>
        )}
        {mood === "blocked" && (
          <g className="celia-shield">
            <path d="M190 112 L216 121 L216 145 Q216 169 190 182 Q164 169 164 145 L164 121 Z"
              fill={`url(#shield${id})`} stroke="#fff" strokeOpacity="0.5" strokeWidth="2" />
            <path d="M190 124 L206 130 L206 146 Q206 162 190 171 Q174 162 174 146 L174 130 Z"
              fill="none" stroke="#fff" strokeOpacity="0.55" strokeWidth="2" />
            <ellipse cx="166" cy="164" rx="10" ry="8" fill="#efe4d4" stroke="#e0d0b9" strokeWidth="1" />
          </g>
        )}
      </g>

      {mood === "thinking" && (
        <g className="celia-dots" fill="#cfc4b6">
          <circle cx="200" cy="70" r="5" /><circle cx="214" cy="58" r="5" /><circle cx="228" cy="46" r="5" />
        </g>
      )}
      {mood === "signed" && (
        <g className="celia-sparkles" fill="#5fd39a">
          {[0, 45, 90, 135, 180, 225, 270, 315].map((a) => (
            <g key={a} transform={`rotate(${a} 120 130)`}>
              <path d="M120 22 l3 8 l8 3 l-8 3 l-3 8 l-3 -8 l-8 -3 l8 -3 z" />
            </g>
          ))}
        </g>
      )}
      {mood === "sleepy" && (
        <g className="celia-zzz" fill="#a89f95" fontFamily="inherit" fontWeight="700">
          <text x="190" y="80" fontSize="20">z</text><text x="206" y="62" fontSize="15">z</text>
        </g>
      )}
    </svg>
  );
}

function Eyes({ mood }: { mood: Mood }) {
  if (mood === "signed") {
    return (
      <g fill="none" stroke={INK} strokeWidth="5" strokeLinecap="round" strokeLinejoin="round">
        <path d="M86 140 L97 128 L108 140" /><path d="M132 140 L143 128 L154 140" />
      </g>
    );
  }
  if (mood === "sleepy") {
    // round eyes with heavy, gently drooping lids (half closed)
    return (
      <g>
        {[97, 143].map((cx) => (
          <g key={cx}>
            <path d={`M${cx - 9.9} 135 Q${cx} 139 ${cx + 9.9} 135 A10 10 0 0 1 ${cx - 9.9} 135 Z`} fill={INK} />
            <circle cx={cx - 3} cy="141" r="1.8" fill="#fff" opacity="0.8" />
            <path d={`M${cx - 12} 134 Q${cx} 139 ${cx + 12} 134`} stroke={INK} strokeWidth="2.6" fill="none" strokeLinecap="round" />
          </g>
        ))}
      </g>
    );
  }
  const look = mood === "thinking" ? "translate(-4 -6)" : undefined;
  const r = mood === "blocked" ? 10 : 11;
  return (
    <g>
      {mood === "blocked" && (
        <g stroke={INK} strokeWidth="4" strokeLinecap="round">
          <path d="M84 114 L106 120" /><path d="M156 114 L134 120" />
        </g>
      )}
      <g className="celia-eyes" transform={look}>
        {[97, 143].map((cx) => (
          <g key={cx}>
            <circle cx={cx} cy="134" r={r} fill={INK} />
            <circle cx={cx - 4} cy="129" r="3.8" fill="#fff" />
            <circle cx={cx + 3.5} cy="138" r="1.6" fill="#fff" opacity="0.8" />
          </g>
        ))}
      </g>
    </g>
  );
}

function Mouth({ mood }: { mood: Mood }) {
  const d = mood === "blocked" ? "M112 158 L128 158"
    : mood === "signed" ? "M108 153 Q120 166 132 153"
    : mood === "sleepy" ? "M114 157 Q120 160 126 157"
    : "M112 155 Q120 162 128 155";
  return <path d={d} fill="none" stroke={INK} strokeWidth="3" strokeLinecap="round" />;
}

const LEAF = "M0 0 C7 -11 22 -12 30 -2 C22 7 8 8 0 0 Z";

function Leaf({ x, y, angle, flip = false, className = "" }: { x: number; y: number; angle: number; flip?: boolean; className?: string }) {
  return (
    <g transform={`translate(${x} ${y})`}>
      <g className={className}>
        <g transform={`${flip ? "scale(-1 1) " : ""}rotate(${angle})`}>
          <path d={LEAF} fill="#7ccf7f" />
          <path d="M2 -1 C10 -4 18 -4 26 -2" stroke="#5aa95f" strokeWidth="1.4" fill="none" strokeLinecap="round" />
        </g>
      </g>
    </g>
  );
}

function Sprout({ tier, dropLeaf }: { tier: number; dropLeaf: boolean }) {
  if (tier === 0) {
    return (
      <g className="celia-sprout">
        <ellipse cx="120" cy="75" rx="10" ry="7.5" fill="#b98b5b" />
        <path d="M115 73 Q120 69 125 73" stroke="#8d6640" strokeWidth="1.6" fill="none" strokeLinecap="round" />
        <path d="M120 68 q2 -5 6 -6" stroke="#7ccf7f" strokeWidth="2.4" fill="none" strokeLinecap="round" />
        {dropLeaf && <Leaf x={122} y={78} angle={-20} className="celia-leaf-fall" />}
      </g>
    );
  }
  const h = tier === 1 ? 24 : tier === 2 ? 38 : 46;
  const top = 82 - h;
  return (
    <g className="celia-sprout">
      <path d={`M120 84 C118 ${84 - h / 2} 122 ${top + 8} 120 ${top}`} stroke="#5fae63" strokeWidth="4" fill="none" strokeLinecap="round" />
      <Leaf x={120} y={top + 4} angle={-28} flip />
      <Leaf x={120} y={top + 4} angle={-28} className={dropLeaf ? "celia-leaf-fall" : ""} />
      {tier >= 2 && <Leaf x={119} y={top + 24} angle={4} flip className="celia-leaf-low" />}
      {tier >= 3 && (
        <g transform={`translate(120 ${top - 6})`} className="celia-flower">
          {[0, 72, 144, 216, 288].map((a) => (
            <ellipse key={a} cx="0" cy="-7" rx="4.6" ry="6.5" fill="#f6a9c6" transform={`rotate(${a})`} />
          ))}
          <circle r="4.2" fill="#f7cf5a" />
        </g>
      )}
    </g>
  );
}
