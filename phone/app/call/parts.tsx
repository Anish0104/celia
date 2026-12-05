"use client";
import type { Row } from "@/lib/callText";
import type { Speaker } from "@/lib/live";
import Pill from "../_ui/Pill";

export type Line = { speaker: Speaker; text: string; final: boolean };

/** The call's transcript: who said what, newest at the bottom. Lines still being heard are grey. */
export function Transcript({ lines, empty = "Nothing said yet." }: { lines: Line[]; empty?: string }) {
  if (!lines.length) return <p className="muted mt16" style={{ fontSize: 15 }}>{empty}</p>;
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

const TONE = { ok: ["ok", "OK"], bad: ["bad", "Flag"], ask: ["need", "Needs you"] } as const;

/** Flags from the call (red), the promise and hand-offs: evidence-chip style, status in words. */
export function CallRows({ rows }: { rows: Row[] }) {
  return (
    <div>
      {rows.map((r) => (
        <div key={r.key} className="ev">
          <div className="top"><b>{r.href ? <a href={r.href}>{r.text} →</a> : r.text}</b><Pill tone={TONE[r.tone][0]}>{TONE[r.tone][1]}</Pill></div>
          {r.sub && <p className="muted mt8" style={{ fontSize: 14, margin: "6px 0 0" }}>{r.sub}</p>}
        </div>
      ))}
    </div>
  );
}
