import Celia from "./Celia";

/** The assistant trigger: ink pill, 28px Celia, one line of state. Tap toggles, hold talks, triple-tap = Control. */
export default function Capsule({ label, thinking, expanded, needs, light, onPointerDown, onPointerUp, onPointerLeave }: {
  label: string; thinking?: boolean; expanded: boolean; needs?: boolean; light?: boolean;
  onPointerDown?: () => void; onPointerUp?: () => void; onPointerLeave?: () => void;
}) {
  return (
    <button type="button" className={`capsule${needs ? " needs" : ""}${light ? " light" : ""}`} aria-expanded={expanded} aria-label={`Celia: ${label}`}
      onPointerDown={onPointerDown} onPointerUp={onPointerUp} onPointerLeave={onPointerLeave}
      onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onPointerUp?.(); } }}>
      <Celia mood={thinking ? "think" : "idle"} size={28} />
      {needs && <span className="cdot" aria-hidden="true" />}
      <span>{label}</span>
    </button>
  );
}
