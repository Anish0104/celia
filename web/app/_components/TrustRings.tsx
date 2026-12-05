"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { useReducedMotion } from "framer-motion";

// Trust = rings: three thin organic loops around Celia (1.25x / 1.45x / 1.65x her radius).
// Each ring has smooth periodic lobes (3-5 lobes, +-3-5% radius) that morph slowly out of phase.
// Lit rings (--primary) = trust tier from GET /trust; unlit rings stay light grey (--ring-unlit).
// Under prefers-reduced-motion, the wobbly shape stays static without morphing.
type RingSpec = { r: number; lobes: [number, number]; amp: [number, number]; dur: number; p1: number; p2: number; dir: 1 | -1 };
const RINGS: RingSpec[] = [
  { r: 125, lobes: [3, 5], amp: [0.032, 0.015], dur: 9.2,  p1: 0.4, p2: 1.7, dir: 1 },
  { r: 145, lobes: [4, 3], amp: [0.034, 0.014], dur: 11.6, p1: 2.3, p2: 0.5, dir: -1 },
  { r: 165, lobes: [5, 4], amp: [0.031, 0.016], dur: 13.8, p1: 4.1, p2: 3.2, dir: 1 },
];
const BOX = 1.8; // viewBox -180..180: 100 units still equals size / 2, with room for +5% lobes
const STEPS = 36;
type Anim = null | "draw" | "fade";

function wobblyPath(spec: RingSpec, tSec: number): string {
  const w = (Math.PI * 2) / spec.dur;
  const pts: [number, number][] = [];
  for (let k = 0; k < STEPS; k++) {
    const theta = (k / STEPS) * Math.PI * 2 - Math.PI / 2;
    const f1 = spec.lobes[0] * theta + spec.p1 + spec.dir * w * tSec;
    const f2 = spec.lobes[1] * theta + spec.p2 - spec.dir * w * tSec;
    const rad = spec.r * (1 + spec.amp[0] * Math.sin(f1) + spec.amp[1] * Math.cos(f2));
    pts.push([rad * Math.cos(theta), rad * Math.sin(theta)]);
  }
  const f = (n: number) => n.toFixed(2);
  let d = `M${f(pts[0][0])},${f(pts[0][1])}`;
  for (let k = 0; k < STEPS; k++) {
    const p0 = pts[(k - 1 + STEPS) % STEPS];
    const p1 = pts[k];
    const p2 = pts[(k + 1) % STEPS];
    const p3 = pts[(k + 2) % STEPS];
    const c1x = p1[0] + (p2[0] - p0[0]) / 6;
    const c1y = p1[1] + (p2[1] - p0[1]) / 6;
    const c2x = p2[0] - (p3[0] - p1[0]) / 6;
    const c2y = p2[1] - (p3[1] - p1[1]) / 6;
    d += ` C${f(c1x)},${f(c1y)} ${f(c2x)},${f(c2y)} ${f(p2[0])},${f(p2[1])}`;
  }
  return d + " Z";
}

export default function TrustRings({ tier, size }: { tier: number | null | undefined; size: number }) {
  const t = Math.max(0, Math.min(3, Math.floor(tier ?? 0)));
  const [anim, setAnim] = useState<Anim[]>([null, null, null]);
  const prev = useRef<number | null>(null);
  const reduced = useReducedMotion();
  const wrapRef = useRef<HTMLDivElement>(null);
  const baseRefs = useRef<(SVGPathElement | null)[]>([]);
  const litRefs = useRef<(SVGPathElement | null)[]>([]);
  const initialPaths = useMemo(() => RINGS.map((r) => wobblyPath(r, 0)), []);

  useEffect(() => {
    const p = prev.current;
    prev.current = tier == null ? null : t;
    if (p == null || tier == null || p === t) return;
    setAnim([0, 1, 2].map((i) => (t > i && !(p > i) ? "draw" : !(t > i) && p > i ? "fade" : null)));
    const timer = setTimeout(() => setAnim([null, null, null]), 1400);
    return () => clearTimeout(timer);
  }, [t, tier]);

  useEffect(() => {
    if (reduced) {
      RINGS.forEach((spec, i) => {
        const d = initialPaths[i];
        baseRefs.current[i]?.setAttribute("d", d);
        litRefs.current[i]?.setAttribute("d", d);
      });
      return;
    }
    let raf = 0;
    let visible = true;
    let tabOpen = typeof document !== "undefined" ? !document.hidden : true;
    const startMs = performance.now();

    const step = (now: number) => {
      if (!visible || !tabOpen) { raf = 0; return; }
      const sec = (now - startMs) / 1000;
      for (let i = 0; i < RINGS.length; i++) {
        const d = wobblyPath(RINGS[i], sec);
        baseRefs.current[i]?.setAttribute("d", d);
        litRefs.current[i]?.setAttribute("d", d);
      }
      raf = requestAnimationFrame(step);
    };
    const kick = () => { if (!raf && visible && tabOpen) raf = requestAnimationFrame(step); };

    const onVis = () => { tabOpen = !document.hidden; if (tabOpen) kick(); };
    document.addEventListener("visibilitychange", onVis);

    let io: IntersectionObserver | null = null;
    if (typeof IntersectionObserver !== "undefined" && wrapRef.current) {
      io = new IntersectionObserver(([e]) => { visible = e.isIntersecting; if (visible) kick(); }, { rootMargin: "120px" });
      io.observe(wrapRef.current);
    }

    kick();
    return () => {
      if (raf) cancelAnimationFrame(raf);
      document.removeEventListener("visibilitychange", onVis);
      io?.disconnect();
    };
  }, [reduced, initialPaths]);

  return (
    <div ref={wrapRef} className="rings" style={{ width: size * BOX, height: size * BOX }} aria-hidden>
      <svg viewBox="-180 -180 360 360">
        {RINGS.map((_, i) => {
          const lit = t > i;
          const a = anim[i];
          return (
            <g key={i}>
              <path ref={(el) => { baseRefs.current[i] = el; }} className="base" d={initialPaths[i]} />
              <path
                key={`${a}-${lit}`}
                ref={(el) => { litRefs.current[i] = el; }}
                className={a ? `lit ${a}` : lit ? "lit" : "lit off"}
                d={initialPaths[i]}
                pathLength={1}
              />
            </g>
          );
        })}
      </svg>
    </div>
  );
}
