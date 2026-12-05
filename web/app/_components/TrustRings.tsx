"use client";
import { useEffect, useId, useRef, useState } from "react";

// Trust = rings. Three thin concentric circles around Celia, each with a few dot nodes; the number
// of lit rings is the trust tier from the API. A ring draws in on a promotion and flickers out at a
// big miss. The whole set turns very slowly. Decorative (aria-hidden); the tier is in Celia's label.
const R = [70.4, 85.2, 100];                 // 38vw / 46vw / 54vw as a share of the outer ring
const NODES = [[20, 140, 250], [60, 190, 300, 350], [10, 110, 230]];
type Anim = null | "draw" | "fade";

export default function TrustRings({ tier, small = false }: { tier: number | null | undefined; small?: boolean }) {
  const id = useId().replace(/:/g, "");
  const t = Math.max(0, Math.min(3, Math.floor(tier ?? 0)));
  const [anim, setAnim] = useState<Anim[]>([null, null, null]);
  const prev = useRef<number | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const [unit, setUnit] = useState(1); // px per viewBox unit, so the nodes stay 5px

  useEffect(() => {
    const p = prev.current;
    prev.current = tier == null ? null : t;
    if (p == null || tier == null || p === t) return;
    setAnim([0, 1, 2].map((i) => (t > i && !(p > i) ? "draw" : !(t > i) && p > i ? "fade" : null)));
    const timer = setTimeout(() => setAnim([null, null, null]), 1400);
    return () => clearTimeout(timer);
  }, [t, tier]);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const on = () => setUnit(Math.max(0.01, el.getBoundingClientRect().width / 220));
    on();
    const ro = new ResizeObserver(on);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  return (
    <div ref={box} className={`rings ${small ? "sm" : ""}`} aria-hidden>
      <svg viewBox="-110 -110 220 220">
        <defs>
          <linearGradient id={`g${id}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="50%" stopColor="#F7B2FB" /><stop offset="80%" stopColor="#786EF1" /><stop offset="100%" stopColor="#5588FB" />
          </linearGradient>
        </defs>
        {R.map((r, i) => {
          const lit = t > i;
          const a = anim[i];
          const cls = a ? `lit ${a}` : lit ? "lit" : "lit off";
          return (
            <g key={i}>
              <circle className="base" r={r} vectorEffect="non-scaling-stroke" />
              <circle key={`${a}-${lit}`} className={cls} r={r} pathLength={1} vectorEffect="non-scaling-stroke"
                transform="rotate(-90)" strokeWidth={small ? 1.5 : 1.2} />
              {NODES[i].map((deg) => {
                const rad = (deg * Math.PI) / 180;
                return <circle key={deg} className={lit ? "" : "node"} cx={Math.cos(rad) * r} cy={Math.sin(rad) * r}
                  r={2.5 / unit} fill={lit ? `url(#g${id})` : undefined} vectorEffect="non-scaling-stroke" />;
              })}
            </g>
          );
        })}
      </svg>
    </div>
  );
}
