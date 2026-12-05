// Celia, built from DOM (app.css .cel). The mood only switches a class, so she never re-mounts.
export type Mood = "idle" | "think" | "ask" | "block" | "boss";

export default function Celia({ mood = "idle", size = 48, className = "" }: { mood?: Mood; size?: number; className?: string }) {
  return (
    <div className={`cel m-${mood}${className ? ` ${className}` : ""}`} style={{ fontSize: size }} aria-hidden="true">
      <div className="ring" />
      <div className="b"><div className="g" /><div className="gl" /></div>
      <div className="e l" /><div className="e r" />
      <div className="sh" /><div className="m" />
      <div className="dots"><i /><i /><i /></div>
    </div>
  );
}
