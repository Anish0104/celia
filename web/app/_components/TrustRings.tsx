"use client";
import { useEffect, useRef, useState } from "react";

// Trust = rings: three thin concentric circles around Celia (1.25x / 1.45x / 1.65x her size across).
// Lit rings (ink) = the trust tier from the API; the rest stay unread grey. A ring draws in on a
// promotion and flickers out at a big miss. Decorative (aria-hidden); the tier is in Celia's label.
const R = [125, 145, 165];  // in units where Celia's radius is 100
const BOX = 1.7;            // the svg spans 1.7x Celia's size (viewBox -170..170)
type Anim = null | "draw" | "fade";

export default function TrustRings({ tier, size }: { tier: number | null | undefined; size: number }) {
  const t = Math.max(0, Math.min(3, Math.floor(tier ?? 0)));
  const [anim, setAnim] = useState<Anim[]>([null, null, null]);
  const prev = useRef<number | null>(null);

  useEffect(() => {
    const p = prev.current;
    prev.current = tier == null ? null : t;
    if (p == null || tier == null || p === t) return;
    setAnim([0, 1, 2].map((i) => (t > i && !(p > i) ? "draw" : !(t > i) && p > i ? "fade" : null)));
    const timer = setTimeout(() => setAnim([null, null, null]), 1400);
    return () => clearTimeout(timer);
  }, [t, tier]);

  return (
    <div className="rings" style={{ width: size * BOX, height: size * BOX }} aria-hidden>
      <svg viewBox="-170 -170 340 340">
        {R.map((r, i) => {
          const lit = t > i;
          const a = anim[i];
          return (
            <g key={i}>
              <circle className="base" r={r} />
              <circle key={`${a}-${lit}`} className={a ? `lit ${a}` : lit ? "lit" : "lit off"} r={r} pathLength={1} transform="rotate(-90)" />
            </g>
          );
        })}
      </svg>
    </div>
  );
}
