/** Three thin rings around Celia. `lit` draws three dark rings over the grey ones, one after another.
 *  To redraw, remount the lit group with a new key (see `drawKey`). */
export default function TrustRings({ size, lit, drawKey = 0 }: { size: number; lit?: boolean; drawKey?: number }) {
  const px = size * 1.7;
  const R = [125, 145, 165];
  return (
    <svg viewBox="-170 -170 340 340" width={px} height={px} aria-hidden="true"
      style={{ position: "absolute", left: "50%", top: "50%", transform: "translate(-50%,-50%)", pointerEvents: "none", overflow: "visible" }}>
      {R.map((r) => <circle key={r} className="rg base" r={r} />)}
      {lit && <g key={drawKey}>{R.map((r, i) => (
        <circle key={r} className="rg lit" r={r} pathLength={1} transform="rotate(-90)" style={{ animationDelay: `${0.1 + i * 0.3}s` }} />))}</g>}
    </svg>
  );
}
