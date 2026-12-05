import type { FormEvent } from "react";
import type { ContextItem } from "../_lib/types";
import Button from "./Button";

/** What the sweep read, read-only, plus the question field and up to 3 chips. */
export default function WhatISeePanel({ items, app = [], total, q, setQ, onAsk, chips, busy, err }: {
  items: ContextItem[]; app?: ContextItem[]; total: number; q: string; setQ: (s: string) => void; onAsk: (q: string) => void;
  chips: string[]; busy?: boolean; err?: string;
}) {
  const submit = (e: FormEvent) => { e.preventDefault(); if (q.trim()) onAsk(q); };
  return (
    <div className="panel drop" role="dialog" aria-label="What I see">
      <div className="between"><span className="eyebrow" style={{ color: "#1D1D1F" }}>What I see</span>
        <span className="mono" style={{ fontSize: 10, letterSpacing: ".08em", color: "#6E6E73" }}>{total} ITEMS · READ-ONLY</span></div>
      {items.length > 0 && <><p className="label mt12">On this screen</p><List items={items} /></>}
      {app.length > 0 && <><p className="label mt12">Across the app</p><List items={app} /></>}
      <form className="askrow" onSubmit={submit}>
        <label htmlFor="celia-ask" className="sr-only" style={{ position: "absolute", width: 1, height: 1, overflow: "hidden", clip: "rect(0 0 0 0)" }}>Ask Celia</label>
        <input id="celia-ask" className="field" value={q} onChange={(e) => setQ(e.target.value)} maxLength={500}
          placeholder="Ask, or hold the capsule to talk" />
        <Button type="submit" disabled={!q.trim() || busy}>Ask</Button>
      </form>
      {chips.length > 0 && <div className="chips">{chips.slice(0, 3).map((c) => (
        <button key={c} type="button" className="chip" onClick={() => onAsk(c)} disabled={busy}>{c}</button>))}</div>}
      {err && <p className="red mt8" style={{ fontSize: 14 }}>{err}</p>}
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
