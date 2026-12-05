"use client";
import { useEffect, useId, useRef, useState } from "react";
import { ANGRY_MS, MOOD_TINT, PEARL, SHEEN, SHEEN_LOOP_S, TINT_MS, celiaLabel, type Cue, type Mood } from "@/lib/celia";

// Celia in 2D: the same character as the 3D one (pearl blob, oval eyes, small mouth) with the same
// mood tints, for prefers-reduced-motion, no WebGL, and while the 3D version loads. Reactions
// (head shake, hop, squish, spin, stretch, glances) run as Web Animations on fixed elements, so
// nothing remounts; with `still` she only changes colour and face. Original artwork.
const INK = "#141418";

type FxName = "shake" | "hop" | "poke" | "spin" | "stretch" | "bounce";
const FX: Record<FxName, [Keyframe[], number]> = {
  shake: [[{ transform: "translateX(0)" }, { transform: "translateX(-9px) rotate(-3deg)" }, { transform: "translateX(8px) rotate(3deg)" },
    { transform: "translateX(-7px) rotate(-2deg)" }, { transform: "translateX(6px) rotate(2deg)" }, { transform: "translateX(-3px)" }, { transform: "translateX(0)" }], 650],
  hop: [[{ transform: "translateY(0) scale(1, 1)" }, { transform: "translateY(-26px) scale(.96, 1.06)", offset: 0.45 },
    { transform: "translateY(0) scale(1.08, .9)", offset: 0.85 }, { transform: "translateY(0) scale(1, 1)" }], 600],
  poke: [[{ transform: "translateY(0) scale(1, 1)" }, { transform: "translateY(0) scale(1.14, .8)", offset: 0.18 },
    { transform: "translateY(-10px) scale(1, 1)", offset: 0.4 }, { transform: "translateY(0)", offset: 0.55 }, { transform: "translateY(-6px)", offset: 0.7 },
    { transform: "translateY(0)", offset: 0.82 }, { transform: "translateY(-3px)", offset: 0.91 }, { transform: "translateY(0)" }], 900],
  spin: [[{ transform: "scaleX(1)" }, { transform: "scaleX(-1)", offset: 0.5 }, { transform: "scaleX(1)" }], 800],
  stretch: [[{ transform: "scale(1, 1)" }, { transform: "scale(.94, 1.15)", offset: 0.5 }, { transform: "scale(1, 1)" }], 900],
  bounce: [[{ transform: "translateY(0)" }, { transform: "translateY(-10px)", offset: 0.5 }, { transform: "translateY(0)" }], 500],
};

export default function CeliaSVG({ mood = "idle", tier = 0, size = 160, dark = false, still = false, bus }: {
  mood?: Mood; tier?: number; size?: number; dark?: boolean; still?: boolean; bus?: EventTarget;
}) {
  const id = useId().replace(/:/g, "");
  const t = Math.max(0, Math.min(3, Math.floor(tier || 0)));
  const svg = useRef<SVGSVGElement>(null);
  const fxEl = useRef<SVGGElement>(null);
  const lookEl = useRef<SVGGElement>(null);
  const [angry, setAngry] = useState(false);
  const [blink, setBlink] = useState(false);
  const [glance, setGlance] = useState<[number, number] | null>(null);
  const angryTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const glanceTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const moving = () => !still && !window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
  const play = (name: FxName) => {
    if (!moving()) return;
    try { fxEl.current?.animate?.(FX[name][0], { duration: FX[name][1], easing: "ease-in-out" }); } catch {}
  };
  const flashAngry = () => {
    setAngry(true);
    clearTimeout(angryTimer.current);
    angryTimer.current = setTimeout(() => setAngry(false), ANGRY_MS);
  };

  // mood entries: blocked -> red + head shake; signed -> hop
  const prev = useRef<Mood | null>(null);
  useEffect(() => {
    if (prev.current === mood) return;
    prev.current = mood;
    if (mood === "blocked") { flashAngry(); play("shake"); }
    else { clearTimeout(angryTimer.current); setAngry(false); } // leaving blocked ends the red at once
    if (mood === "signed") play("hop");
  }, [mood]); // eslint-disable-line react-hooks/exhaustive-deps

  // cues from the wrapper / the page
  useEffect(() => {
    if (!bus) return;
    const on = (e: Event) => {
      const c = (e as CustomEvent<Cue>).detail;
      if (c.kind === "attack") { flashAngry(); play("shake"); }
      else if (c.kind === "hop" || c.kind === "poke" || c.kind === "spin" || c.kind === "stretch") play(c.kind);
      else if (c.kind === "idle") {
        if (c.what === "bounce") play("bounce");
        else if (moving()) {
          try {
            lookEl.current?.animate?.([{ transform: "translateX(0)" }, { transform: "translateX(-6px)", offset: 0.3 },
              { transform: "translateX(6px)", offset: 0.7 }, { transform: "translateX(0)" }], { duration: 1800, easing: "ease-in-out" });
          } catch {}
        }
      } else if (c.kind === "look" && svg.current && moving()) {
        const r = svg.current.getBoundingClientRect();
        const dx = Math.max(-1, Math.min(1, (c.x - (r.left + r.width / 2)) / (window.innerWidth / 2)));
        const dy = Math.max(-1, Math.min(1, (c.y - (r.top + r.height / 2)) / (window.innerHeight / 2)));
        setGlance([dx * 7, dy * 5]);
        clearTimeout(glanceTimer.current);
        glanceTimer.current = setTimeout(() => setGlance(null), c.ms ?? 1200);
      }
    };
    bus.addEventListener("cue", on);
    return () => bus.removeEventListener("cue", on);
  }, [bus, still]); // eslint-disable-line react-hooks/exhaustive-deps

  // blink every 3-6 s at random
  useEffect(() => {
    if (still) return;
    let timer: ReturnType<typeof setTimeout>;
    const next = () => {
      timer = setTimeout(() => { setBlink(true); timer = setTimeout(() => { setBlink(false); next(); }, 150); }, 3000 + Math.random() * 3000);
    };
    next();
    return () => clearTimeout(timer);
  }, [still]);
  useEffect(() => () => { clearTimeout(angryTimer.current); clearTimeout(glanceTimer.current); }, []);

  const tm: Mood = angry ? "blocked" : mood === "blocked" ? "idle" : mood;
  const tint = MOOD_TINT[tm];
  const lean = mood === "asking" ? "rotate(7 120 190)" : undefined;
  const ink = dark ? "#F5F5F7" : "#1D1D1F";
  const squash = mood === "blocked" ? "translate(120 132) scale(1.08 0.9) translate(-120 -132)" : undefined;
  const fade = `${TINT_MS}ms ease`;

  return (
    <svg ref={svg} viewBox="0 0 240 240" width={size} height={size} role="img" aria-label={celiaLabel(mood, t)}
      className={`c2d ${still ? "" : "c2d-live"} c2d-${mood}`} style={{ overflow: "visible", display: "block" }}>
      <defs>
        <radialGradient id={`b${id}`} cx="36%" cy="28%" r="80%">
          <stop offset="0%" stopColor="#ffffff" />
          <stop offset="60%" stopColor={PEARL} />
          <stop offset="100%" stopColor={dark ? "#d4cfe6" : "#e4e1ef"} />
        </radialGradient>
        {/* the pearl's sheen: blue -> lilac -> peach, slowly turning */}
        <linearGradient id={`s${id}`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor={SHEEN[0]} />
          <stop offset="50%" stopColor={SHEEN[1]} />
          <stop offset="100%" stopColor={SHEEN[2]} />
          {!still && <animateTransform attributeName="gradientTransform" type="rotate" from="0 .5 .5" to="360 .5 .5" dur={`${SHEEN_LOOP_S}s`} repeatCount="indefinite" />}
        </linearGradient>
        {/* the mood tint: core in the middle, rim at the edge */}
        <radialGradient id={`m${id}`} cx="42%" cy="38%" r="70%">
          <stop offset="0%" style={{ stopColor: tint.core, transition: `stop-color ${fade}` }} />
          <stop offset="70%" style={{ stopColor: tint.core, transition: `stop-color ${fade}` }} />
          <stop offset="100%" style={{ stopColor: tint.rim, transition: `stop-color ${fade}` }} />
        </radialGradient>
        <radialGradient id={`f${id}`} cx="50%" cy="50%" r="50%">
          <stop offset="70%" stopColor="#fff" stopOpacity="0" />
          <stop offset="100%" stopColor={tm === "idle" ? SHEEN[1] : tint.rim} stopOpacity="0.65" />
        </radialGradient>
        <radialGradient id={`d${id}`}>
          <stop offset="0%" stopColor="#000" stopOpacity={dark ? 0.5 : 0.18} />
          <stop offset="100%" stopColor="#000" stopOpacity="0" />
        </radialGradient>
      </defs>

      <ellipse cx="120" cy="212" rx="62" ry="10" fill={`url(#d${id})`} />

      <g className="c2d-body" transform={lean}>
        <g ref={fxEl} className="c2d-fx">
          <g transform={squash} style={{ opacity: mood === "sleepy" ? 0.88 : 1, transition: `opacity ${fade}` }}>
            <ellipse cx="120" cy="132" rx="74" ry="64" fill={`url(#b${id})`} />
            <ellipse cx="120" cy="132" rx="74" ry="64" fill={`url(#s${id})`} style={{ opacity: 0.3 * (1 - tint.amt), transition: `opacity ${fade}` }} />
            <ellipse cx="120" cy="132" rx="74" ry="64" fill={`url(#m${id})`} className={tm === "thinking" && !still ? "c2d-pulse" : undefined}
              style={{ opacity: tint.amt, transition: `opacity ${fade}` }} />
            <ellipse cx="120" cy="132" rx="74" ry="64" fill={`url(#f${id})`} />
            <ellipse cx="94" cy="98" rx="24" ry="11" fill="#fff" opacity="0.8" transform="rotate(-20 94 98)" />
            <ellipse cx="80" cy="150" rx="9" ry="5" fill="#f4a9a8" opacity="0.4" />
            <ellipse cx="160" cy="150" rx="9" ry="5" fill="#f4a9a8" opacity="0.4" />
            <g ref={lookEl}>
              <g style={{ transform: glance ? `translate(${glance[0]}px, ${glance[1]}px)` : undefined, transition: "transform .2s ease-out" }}>
                <Eyes mood={mood} blink={blink} />
                {angry && (
                  <g fill="none" stroke={INK} strokeWidth="4.5" strokeLinecap="round">
                    <path d="M84 92 L108 101" /><path d="M156 92 L132 101" />
                  </g>
                )}
              </g>
            </g>
            <Mouth mood={angry && mood !== "signed" ? "blocked" : mood} />
          </g>
        </g>
      </g>

      {mood === "thinking" && (
        <g className="c2d-orbit" fill="#8E8E93">
          <circle cx="120" cy="52" r="5" /><circle cx="186" cy="88" r="4" /><circle cx="54" cy="88" r="4" />
        </g>
      )}
      {mood === "asking" && (
        <g transform="translate(180 50)" stroke={ink} fill="none" strokeWidth="1.5">
          <circle r="17" />
          <text y="7" textAnchor="middle" fontSize="21" fontWeight="300" fill={ink} stroke="none" fontFamily="sans-serif">?</text>
        </g>
      )}
      {mood === "sleepy" && (
        <text className="c2d-z" x="176" y="70" fontSize="22" fontWeight="500" fill={ink} fontFamily="sans-serif">z</text>
      )}
      {mood === "blocked" && (
        <g className="c2d-shield">
          <circle cx="120" cy="132" r="96" fill="#fff" fillOpacity={dark ? 0.06 : 0.25} stroke={dark ? "#d8d8dc" : "#8E8E93"} strokeOpacity="0.7" strokeWidth="2" />
          <path d="M60 92 A80 80 0 0 1 120 52" stroke="#fff" strokeOpacity="0.8" strokeWidth="3" fill="none" strokeLinecap="round" />
        </g>
      )}
      {mood === "signed" && (
        <path className="c2d-check" d="M168 50 l9 9 l17 -19" pathLength={40} fill="none" stroke={ink} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      )}
    </svg>
  );
}

function Eyes({ mood, blink }: { mood: Mood; blink: boolean }) {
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
    <g transform={`translate(${dx} ${dy})`}>
      <g className="c2d-eyes" style={{ transform: blink ? "scaleY(.1)" : undefined, transition: "transform 70ms ease-in-out" }}>
        {[98, 142].map((cx) => (
          <g key={cx}>
            <ellipse cx={cx} cy={cy} rx="9.5" ry={ry} fill={INK} />
            {mood !== "sleepy" && <ellipse cx={cx - 3} cy={cy - ry / 2.4} rx="3" ry="3.6" fill="#fff" />}
          </g>
        ))}
      </g>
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
