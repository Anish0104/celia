"use client";
// App root: mock-mode detection, screen context for the assistant, the 2 s intent poll,
// the live alert, and the floating Celia capsule (sweep -> "What I see" -> margin notes).
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ask, isMock, listIntents, mockForced, store } from "../_lib/client";
import { customerName, kindOf } from "../_lib/approval";
import { usd } from "../_lib/format";
import { Registry, sweepSchedule } from "../_lib/screenContext";
import type { AskResponse, ContextItem, Intent, ScreenName } from "../_lib/types";

interface Note { q: string; r: AskResponse }
interface AppState {
  registry: Registry; screen: ScreenName | null; setScreen: (s: ScreenName | null) => void;
  mock: boolean | null; openAssistant: () => void; alert: Intent | null;
}
const Ctx = createContext<AppState | null>(null);
export const useApp = () => { const c = useContext(Ctx); if (!c) throw new Error("inside AppShell only"); return c; };

/** Each screen calls this with what it shows. Items unregister when the screen unmounts. */
export function useScreenContext(screen: ScreenName | null, items: ContextItem[]) {
  const { registry, setScreen } = useApp();
  const owner = useRef(`o${Math.random().toString(36).slice(2)}`).current;
  const key = JSON.stringify(items);
  useEffect(() => { setScreen(screen); }, [screen, setScreen]);
  useEffect(() => { registry.set(owner, items); }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => registry.remove(owner), [registry, owner]);
}

/** Poll every `ms` while the tab is visible. */
export function usePoll(fn: () => Promise<void> | void, ms = 2000, deps: unknown[] = []) {
  useEffect(() => {
    let stop = false, timer: ReturnType<typeof setTimeout>;
    const tick = async () => {
      if (!stop && document.visibilityState === "visible") { try { await fn(); } catch { /* keep polling */ } }
      if (!stop) timer = setTimeout(tick, ms);
    };
    tick();
    const wake = () => { if (document.visibilityState === "visible") { clearTimeout(timer); tick(); } };
    document.addEventListener("visibilitychange", wake);
    return () => { stop = true; clearTimeout(timer); document.removeEventListener("visibilitychange", wake); };
  }, deps); // eslint-disable-line react-hooks/exhaustive-deps
}

function beep() {
  try {
    const ac = new (window.AudioContext || (window as any).webkitAudioContext)();
    const o = ac.createOscillator(); const g = ac.createGain();
    o.frequency.value = 880; g.gain.value = 0.08; o.connect(g); g.connect(ac.destination);
    o.start(); o.stop(ac.currentTime + 0.18);
  } catch { /* no audio */ }
}

export default function AppShell({ children }: { children: ReactNode }) {
  const registry = useMemo(() => new Registry(), []);
  const [screen, setScreen] = useState<ScreenName | null>(null);
  const [mock, setMockState] = useState<boolean | null>(null);
  const [alert, setAlert] = useState<Intent | null>(null);
  const [openSignal, setOpenSignal] = useState(0);
  const known = useRef<Set<string> | null>(null);

  useEffect(() => { isMock().then(setMockState); }, []);

  // live alert: a new intent that needs approval appears
  usePoll(async () => {
    const intents = await listIntents();
    const waiting = intents.filter((i) => i.status === "needs_approval" || i.status === "pending");
    if (known.current === null) { known.current = new Set(waiting.map((i) => i.intent_id)); return; }
    const fresh = waiting.find((i) => !known.current!.has(i.intent_id));
    waiting.forEach((i) => known.current!.add(i.intent_id));
    if (fresh) {
      setAlert(fresh);
      if (store.get("celia_alerts") === "1") { navigator.vibrate?.([200, 100, 200]); beep(); }
    }
  }, 2000);

  const state: AppState = { registry, screen, setScreen, mock, alert, openAssistant: () => setOpenSignal((n) => n + 1) };
  return (
    <Ctx.Provider value={state}>
      <div className="celia-app">
        <div className="frame" id="celia-scroll">
          <Capsule openSignal={openSignal} />
          <main>{children}</main>
        </div>
        <span className="sandbox">Sandbox{mock ? " · mock" : ""}</span>
        {alert && <LiveAlert intent={alert} onClose={() => setAlert(null)} />}
      </div>
    </Ctx.Provider>
  );
}

function LiveAlert({ intent, onClose }: { intent: Intent; onClose: () => void }) {
  const kind = { write_off: "Write-off", payment_plan: "Payment plan", discount: "Discount" }[kindOf(intent)];
  return (
    <div className="alert" role="alertdialog" aria-label="Celia needs you">
      <p className="muted">Celia needs you</p>
      <p className="sentence">{customerName(intent)} · {kind} · {usd(intent.total_cents)}</p>
      <a className="button primary" href={`/approve/${intent.intent_id}`} onClick={onClose}>Review</a>
      <button className="ghost" onClick={onClose}>Later</button>
    </div>
  );
}

// ---------- the capsule

type Phase = "idle" | "reading" | "seen" | "asking" | "answering" | "answered" | "error";
const DEFAULT_Q: Record<ScreenName, string[]> = {
  approval: ["Why not approve?", "Why is this here?", "What was hidden?"],
  trust: ["How did Celia earn this limit?", "What happens after a big miss?", "What does the promotion change?"],
  inbox: ["What needs me?", "What did Celia handle alone?", "Why is Acme here?"],
  customer: ["Will Acme keep its promise?", "What promises did Acme break?", "Why is the score low?"],
  brief: ["What happened overnight?", "What should I look at first?", "Were there any scams?"],
};

const elFor = (id: string) => document.querySelector<HTMLElement>(`[data-ctx="${CSS.escape(id)}"]`);

function flash(el: HTMLElement | null, cls = "outline", ms = 1500) {
  if (!el) return;
  el.scrollIntoView({ behavior: "smooth", block: "center" });
  el.classList.add(cls); setTimeout(() => el.classList.remove(cls), ms);
}

function Capsule({ openSignal }: { openSignal: number }) {
  const { registry, screen, alert } = useApp();
  const [items, setItems] = useState<ContextItem[]>(registry.items());
  const [phase, setPhase] = useState<Phase>("idle");
  const [seen, setSeen] = useState<ContextItem[]>([]);
  const [line, setLine] = useState<number | null>(null);
  const [notes, setNotes] = useState<Note[]>([]);
  const [expanded, setExpanded] = useState(true);
  const [q, setQ] = useState("");
  const [err, setErr] = useState("");
  const [listening, setListening] = useState(false);
  const hold = useRef<ReturnType<typeof setTimeout> | null>(null);
  const held = useRef(false);
  const taps = useRef<number[]>([]);

  useEffect(() => registry.subscribe(() => setItems(registry.items())), [registry]);
  useEffect(() => { setNotes([]); setSeen([]); setPhase("idle"); }, [screen]);   // history resets per screen
  useEffect(() => { if (openSignal) sweep(); }, [openSignal]);                 // "Ask Celia" button

  const sweep = useCallback(() => {
    const frame = document.getElementById("celia-scroll");
    const top0 = frame?.getBoundingClientRect().top ?? 0;
    const height = frame?.clientHeight ?? window.innerHeight;
    const tops: Record<string, number> = {};
    for (const it of registry.items()) { const el = elFor(it.id); if (el) tops[it.id] = el.getBoundingClientRect().top - top0; }
    const plan = sweepSchedule(registry.items(), tops, height, 700);
    setSeen([]); setPhase("reading"); setLine(0);
    requestAnimationFrame(() => setLine(1));
    plan.forEach(({ item, atMs }) => setTimeout(() => setSeen((s) => [...s, item]), atMs));
    setTimeout(() => { setLine(null); setPhase("seen"); }, 760);
  }, [registry]);

  const submit = async (question: string) => {
    if (!screen || !question.trim()) return;
    setPhase("asking"); setErr("");
    try {
      setPhase("answering");
      const r = await ask(screen, seen.length ? seen : registry.items(), question.trim(),
        notes.map((n) => ({ q: n.q, a: n.r.answer })).slice(-6));
      setNotes((ns) => [...ns, { q: question.trim(), r }].slice(-6)); setExpanded(true); setQ("");
      setPhase("answered");
      if (r.refused === "action_not_allowed") flash(elFor("btn_approve"), "pulse", 1800);
    } catch (e: any) { setErr(String(e?.message || e)); setPhase("error"); }
  };

  const listen = () => {
    const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SR) { setErr("Voice isn't supported here: type instead."); setPhase("seen"); return; }
    const rec = new SR(); rec.lang = "en-US"; rec.interimResults = false;
    rec.onresult = (e: any) => { const t = e.results[0][0].transcript; setQ(t); submit(t); };
    rec.onend = () => setListening(false);
    setListening(true); rec.start();
  };

  const down = () => { held.current = false; hold.current = setTimeout(() => { held.current = true; if (phase === "idle") sweep(); listen(); }, 500); };
  const up = () => {
    if (hold.current) clearTimeout(hold.current);
    if (held.current) return;
    const now = Date.now(); taps.current = [...taps.current.filter((t) => now - t < 600), now];
    if (taps.current.length >= 3) { taps.current = []; window.location.href = "/control"; return; }
    if (phase === "seen" || phase === "answered") { setPhase("idle"); return; }
    sweep();
  };

  const latest = notes[notes.length - 1];
  const chips = latest?.r.followups.length ? latest.r.followups : screen ? DEFAULT_Q[screen] : [];
  const label = alert ? "Celia needs you" : phase === "reading" ? "Reading…" : phase === "answering" || phase === "asking" ? "Thinking…"
    : phase === "error" ? "Something went wrong" : `Celia · ${items.length} things on screen`;
  const open = phase !== "idle" && phase !== "reading";
  // Screens that give the assistant nothing (call, verify, submit, pay, register, control) don't show the capsule.
  if (!screen && !alert && phase === "idle" && notes.length === 0) return null;

  return (
    <>
      <div className="capsule-bar">
        <button className={`capsule ${alert ? "needs" : ""} ${phase}`} onPointerDown={down} onPointerUp={up}
          onPointerLeave={() => hold.current && clearTimeout(hold.current)} aria-label="Celia">
          <span className="dot">●</span> {listening ? "Listening…" : label}
        </button>
      </div>
      {line !== null && <div className="sweep" style={{ transform: `translateY(${line ? "100vh" : "0"})` }} />}
      {(open || phase === "reading") && (
        <div className="panel" role="dialog" aria-label="What I see">
          <p className="k">What I see</p>
          <ul className="seen">{seen.map((it) => (
            <li key={it.id}><span>{it.label} · {it.value}</span> <span className="src">{it.source.toUpperCase()}</span>
              {it.untrusted && <span className="from">from customer</span>}</li>))}</ul>
          {open && <>
            <form onSubmit={(e) => { e.preventDefault(); submit(q); }} className="askrow">
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Ask about this screen" maxLength={500} />
              <button type="submit" disabled={!q.trim() || phase === "answering"}>Ask</button>
            </form>
            <div className="qchips">{chips.slice(0, 3).map((c) => <button key={c} className="ghost" onClick={() => submit(c)}>{c}</button>)}</div>
            {err && <p className="red">{err}</p>}
          </>}
        </div>)}
      {notes.length > 1 && !expanded && <button className="ghost notes-count" onClick={() => setExpanded(true)}>{notes.length} notes</button>}
      {latest && expanded && <MarginNote note={latest} onCollapse={() => setExpanded(false)} older={notes.length - 1} />}
    </>
  );
}

function MarginNote({ note, onCollapse, older }: { note: Note; onCollapse: () => void; older: number }) {
  const { registry } = useApp();
  const [pos, setPos] = useState<{ top: number; lineTop: number } | null>(null);
  const r = note.r;
  useEffect(() => {
    const place = () => {
      const frame = document.getElementById("celia-scroll");
      const el = r.anchor ? elFor(r.anchor) : null;
      if (!frame || !el) { setPos(null); return; }
      const top = el.getBoundingClientRect().bottom - frame.getBoundingClientRect().top + frame.scrollTop;
      setPos({ top: top + 14, lineTop: top });
      el.scrollIntoView({ behavior: "smooth", block: "center" });
    };
    place(); window.addEventListener("resize", place);
    return () => window.removeEventListener("resize", place);
  }, [r.anchor]);
  const cite = (refId: string) => {
    const item = registry.items().find((i) => i.ref.id === refId || i.id === refId);
    flash(item ? elFor(item.id) : null);
  };
  const text = r.refused === "action_not_allowed" ? "Only you can sign. The button's right here."
    : r.refused === "not_on_screen" ? "I can't see that here." : r.answer;
  const body = (
    <div className={`note ${r.refused ? "refused" : ""}`}>
      <p className="nq">{note.q}</p>
      <p>{text}</p>
      <div className="cites">{r.citations.map((c) => (
        <button key={c.ref_id + c.label} className="cite" onClick={() => cite(c.ref_id)}>{c.source.toUpperCase()} · {c.label}</button>))}</div>
      {r.canned && <p className="fine">Canned answer: the assistant isn&apos;t on this backend yet.</p>}
      {older > 0 && <button className="ghost small" onClick={onCollapse}>Collapse · {older + 1} notes</button>}
    </div>
  );
  if (!pos) return <div className="note-wrap under-capsule">{body}</div>;
  return (
    <div className="note-wrap anchored" style={{ top: pos.top }}>
      <span className="note-line" style={{ top: pos.lineTop - pos.top, height: pos.top - pos.lineTop }} />
      {body}
    </div>
  );
}

export { mockForced };
