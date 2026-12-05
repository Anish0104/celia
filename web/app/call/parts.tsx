"use client";
import type { Row } from "@/lib/callText";
import type { Speaker } from "@/lib/live";
import { Status } from "../_story/ui";

export type Line = { speaker: Speaker; text: string; final: boolean };

/** The call's transcript: who said what, newest at the bottom. Lines still being heard are grey. */
export function Transcript({ lines, empty = "Nothing said yet." }: { lines: Line[]; empty?: string }) {
  if (!lines.length) return <p className="muted" style={{ margin: "16px 0 0", fontSize: 15 }}>{empty}</p>;
  return (
    <ol className="transcript" aria-live="polite">
      {lines.map((l, k) => (
        <li key={k} className={l.final ? "" : "pending"}>
          <span className="who">{l.speaker === "caller" ? "Caller" : "Celia"}</span>
          <span>{l.text}</span>
        </li>
      ))}
    </ol>
  );
}

/** Flag rows (red outline), the promise and the hand-offs (outlined). */
export function CallRows({ rows }: { rows: Row[] }) {
  return (
    <div className="stack">
      {rows.map((r) => (
        <Status key={r.key} tone={r.tone} sub={r.sub} className={r.key === "promise" ? "promise" : undefined}>
          {r.href ? <a href={r.href}>{r.text} →</a> : r.text}
        </Status>
      ))}
    </div>
  );
}
