// Celia, built from DOM (app.css .cel). The mood only switches a class, so she never re-mounts.
import type { CSSProperties } from "react";
export type Mood = "idle" | "think" | "ask" | "block" | "boss" | "sleep";

export default function Celia({ mood = "idle", size = 48, className = "", style }: { mood?: Mood; size?: number; className?: string; style?: CSSProperties }) {
  return (
    <div className={`cel m-${mood}${className ? ` ${className}` : ""}`} style={{ fontSize: size, ...style }} aria-hidden="true">
      <div className="ring" />
      <div className="b"><div className="g" /><div className="gl" /></div>
      <div className="e l" /><div className="e r" />
      <div className="sh" /><div className="m" />
      <div className="dots"><i /><i /><i /></div>
    </div>
  );
}
