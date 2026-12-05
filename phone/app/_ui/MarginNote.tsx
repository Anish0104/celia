"use client";
import { useEffect } from "react";
import type { AskResponse } from "../_lib/types";
import { useAssistant } from "./context";

export interface Note { q: string; r: AskResponse }
export const REFUSED_TEXT = "Only you can sign. The button's right here.";

/** Celia's answer. In the flow right under its anchor (a connector line up to it), or, when refused or
 *  when the anchor has no slot on this screen, pinned under the capsule. */
export default function MarginNote({ note, pinned, onCite }: { note: Note; pinned?: boolean; onCite: (refId: string) => void }) {
  const r = note.r;
  const refused = r.refused === "action_not_allowed";
  const text = refused ? REFUSED_TEXT : r.refused === "not_on_screen" ? "I can't see that here." : r.answer;
  const cites = refused ? [{ source: "refused", ref_id: "", label: "action_not_allowed" }] : r.citations;
  const body = (
    <div className="note drop" role={refused ? "status" : undefined} aria-live={refused ? "polite" : undefined}>
      <p className="q">{note.q}</p>
      <p className="ans">{text}</p>
      <div className="cites">{cites.map((c) => (
        <button key={c.source + c.ref_id + c.label} type="button" onClick={() => c.ref_id && onCite(c.ref_id)} disabled={!c.ref_id}
          aria-label={`${c.source} ${c.label}`}><span className="src">{c.source} · {c.label}</span></button>))}</div>
      {r.canned && <p className="fine mt8">Offline · the assistant isn&apos;t on this backend yet</p>}
    </div>
  );
  return pinned ? <div className="note-pinned">{body}</div> : body;
}

/** Put where a note may appear: right under the element with data-ctx={anchor}. */
export function NoteSlot({ anchor }: { anchor: string }) {
  const a = useAssistant();
  useEffect(() => a.registerSlot(anchor), [a.registerSlot, anchor]); // eslint-disable-line react-hooks/exhaustive-deps
  const n = a.note;
  if (!n || n.r.refused || n.r.anchor !== anchor) return null;
  return <MarginNote note={n} onCite={a.cite} />;
}
