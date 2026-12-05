"use client";
import { useEffect, useRef, useState, type FormEvent } from "react";
import type { ContextItem } from "../_lib/types";
import Button from "./Button";
import { REFUSED_TEXT, type Note } from "./MarginNote";

/** The Celia chat: what the sweep read (read-only, folds away once you're chatting), the conversation so far,
 *  the question field and up to 3 chips. It stays open between answers; ✕ or the capsule closes it. */
export default function WhatISeePanel({ items, app = [], total, q, setQ, onAsk, chips, pending, err, notes = [], onShow, onCite, onClose }: {
  items: ContextItem[]; app?: ContextItem[]; total: number; q: string; setQ: (s: string) => void; onAsk: (q: string) => void;
  chips: string[]; pending?: string | null; err?: string; notes?: Note[];
  onShow?: (n: Note) => void; onCite?: (refId: string) => void; onClose?: () => void;
}) {
  const busy = !!pending;
  const chatting = notes.length > 0 || busy;
  const [showSeen, setShowSeen] = useState(!chatting);
  const input = useRef<HTMLInputElement>(null);
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => { if (chatting) setShowSeen(false); }, [chatting]);
  // keep the newest message in view and the field ready for the next question
  useEffect(() => {
    end.current?.scrollIntoView({ block: "nearest" });
    if (!busy && notes.length) input.current?.focus({ preventScroll: true });
  }, [notes.length, busy]);
  const submit = (e: FormEvent) => { e.preventDefault(); if (q.trim() && !busy) onAsk(q); };

  return (
    <div className="panel drop" role="dialog" aria-label="Celia">
      <div className="between">
        <button type="button" className="seen-toggle" aria-expanded={showSeen} onClick={() => setShowSeen((s) => !s)}>
          <span className="eyebrow" style={{ color: "#1D1D1F" }}>What I see</span>
          <span className="mono" style={{ fontSize: 10, letterSpacing: ".08em", color: "#6E6E73" }}>{total} ITEMS · READ-ONLY {showSeen ? "▴" : "▾"}</span>
        </button>
        {onClose && <button type="button" className="xbtn" aria-label="Close" onClick={onClose}>✕</button>}
      </div>
      {showSeen && <>
        {items.length > 0 && <><p className="label mt12">On this screen</p><List items={items} /></>}
        {app.length > 0 && <><p className="label mt12">Across the app</p><List items={app} /></>}
      </>}
      {chatting && <div className="thread" aria-live="polite">
        {notes.map((n, i) => <Msg key={i} n={n} onShow={onShow} onCite={onCite} />)}
        {busy && <div className="msg"><p className="me">{pending}</p><div className="ans"><p className="thinking">Thinking…</p></div></div>}
        <div ref={end} />
      </div>}
      <form className="askrow mt12" onSubmit={submit}>
        <label htmlFor="celia-ask" className="sr-only" style={{ position: "absolute", width: 1, height: 1, overflow: "hidden", clip: "rect(0 0 0 0)" }}>Ask Celia</label>
        <input id="celia-ask" ref={input} className="field" value={q} onChange={(e) => setQ(e.target.value)} maxLength={500}
          placeholder={notes.length ? "Ask a follow-up" : "Ask, or hold the capsule to talk"} />
        <Button type="submit" disabled={!q.trim() || busy}>Ask</Button>
      </form>
      {chips.length > 0 && <div className="chips">{chips.slice(0, 3).map((c) => (
        <button key={c} type="button" className="chip" onClick={() => onAsk(c)} disabled={busy}>{c}</button>))}</div>}
      {err && <p className="red mt8" style={{ fontSize: 14 }}>{err}</p>}
    </div>
  );
}

function Msg({ n, onShow, onCite }: { n: Note; onShow?: (n: Note) => void; onCite?: (refId: string) => void }) {
  const r = n.r;
  const refused = r.refused === "action_not_allowed";
  const text = refused ? REFUSED_TEXT : r.refused === "not_on_screen" ? "I can't see that here." : r.answer;
  const cites = refused ? [{ source: "refused", ref_id: "", label: "action_not_allowed" }] : r.citations;
  const canShow = !!onShow && (refused || !!r.anchor);
  return (
    <div className="msg">
      <p className="me">{n.q}</p>
      <div className={`ans${refused ? " refused" : ""}`} role={refused ? "status" : undefined}>
        <p>{text}</p>
        {cites.length > 0 && <div className="cites">{cites.map((c) => (
          <button key={c.source + c.ref_id + c.label} type="button" onClick={() => c.ref_id && onCite?.(c.ref_id)} disabled={!c.ref_id}
            aria-label={`${c.source} ${c.label}`}><span className="src">{c.source} · {c.label}</span></button>))}</div>}
        {canShow && <button type="button" className="show" onClick={() => onShow!(n)}>{refused ? "Show me the button" : "Show on screen"} →</button>}
        {r.canned && <p className="fine mt8">Offline · the assistant isn&apos;t on this backend yet</p>}
      </div>
    </div>
  );
}

function List({ items }: { items: ContextItem[] }) {
  return (
    <ul>{items.map((it) => (
      <li key={it.id}>
        <span><span className="l">{it.label}</span> · <span className="v">{it.value}</span>{it.untrusted && <span className="from">from customer</span>}</span>
        <span className="src">{it.source}</span>
      </li>))}
    </ul>
  );
}
