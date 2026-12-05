import type { ReactNode } from "react";
import Celia, { type Mood } from "./Celia";

// Celia at the top of a page, with one live line saying what she is doing (set from real state).
export default function CeliaHero({ mood, line, sub, tier, dropLeaf, size = 150 }: {
  mood: Mood; line: string; sub?: ReactNode; tier?: number | null; dropLeaf?: boolean; size?: number;
}) {
  return (
    <div className="card hero" aria-live="polite">
      <Celia mood={mood} tier={tier ?? 1} size={size} dropLeaf={dropLeaf} />
      <div style={{ flex: 1, minWidth: 0 }}>
        <div key={line} className="say say-fade">{line}</div>
        {sub && <div className="sub">{sub}</div>}
      </div>
    </div>
  );
}
