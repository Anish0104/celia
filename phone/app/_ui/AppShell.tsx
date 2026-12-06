"use client";
// App root: mock-mode detection, screen context, the 2 s intent poll, the live alert, and the assistant:
// capsule -> sweep (700 ms) -> "What I see" -> margin note under its anchor (or pinned when refused).
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ask, getTrust, isMock, listIntents, mockForced } from "../_lib/client";
import { appItems, capsuleLine, Registry, sweepSchedule } from "../_lib/screenContext";
import type { ContextItem, Intent, ScreenName, Trust } from "../_lib/types";
import { AlertView } from "../_views/views";
import Capsule from "./Capsule";
import { AppCtx, AssistantCtx, type AppState, type AssistantState, type Phase } from "./context";
import MarginNote, { type Note } from "./MarginNote";
import SandboxTag from "./SandboxTag";
import TabBar, { TAB_PATHS } from "./TabBar";
import Sweep from "./Sweep";
import WhatISeePanel from "./WhatISeePanel";

export { useApp, useAssistant, usePoll, useScreenContext } from "./context";
export { mockForced };

const DEFAULT_Q: Record<ScreenName, string[]> = {
  approval: ["Why not approve?", "Just approve it", "Is the check real?"],
  trust: ["How did Celia earn this limit?", "What happens after a big miss?", "What does the promotion change?"],
  inbox: ["What needs me?", "What did Celia handle alone?", "Why is Acme here?"],
  customer: ["Will Acme keep its promise?", "What promises did Acme break?", "Why is the score low?"],
  brief: ["What happened overnight?", "What should I look at first?", "Were there any scams?"],
};
const SWEEP_MS = 700, SWEEP_PX = 1240;   // app.css: @keyframes sweep, 0 -> 1240px in .7s

const elFor = (id: string) => document.querySelector<HTMLElement>(`[data-ctx="${CSS.escape(id)}"]`);
const reduced = () => typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

function beep() {
  try {
    const ac = new (window.AudioContext || (window as any).webkitAudioContext)();
    const o = ac.createOscillator(); const g = ac.createGain();
    o.frequency.value = 880; g.gain.value = 0.08; o.connect(g); g.connect(ac.destination);
    o.start(); o.stop(ac.currentTime + 0.18);
  } catch { /* no audio until the user has tapped once */ }
}

export default function AppShell({ children }: { children: ReactNode }) {
  const registry = useMemo(() => new Registry(), []);
  const [screen, setScreen] = useState<ScreenName | null>(null);
  const [mock, setMockState] = useState<boolean | null>(null);
  const [alert, setAlert] = useState<Intent | null>(null);
  const known = useRef<Set<string> | null>(null);
  const appRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    mockForced();   // store ?mock=0/1 before any redirect drops it
    // every time the app is opened, on any of its own pages, start at the entrance (once per visit).
    // Pages for other people (receipt, submit, pay, mirror, presenter) open directly.
    let welcomed = true;
    try { welcomed = sessionStorage.getItem("celia_welcomed") === "1"; } catch { /* private mode: skip it */ }
    if (!welcomed && /^\/(register|approve(\/.*)?|trust|brief|call|customer\/.*)?$/.test(window.location.pathname)) {
      window.location.replace(`/welcome${window.location.search}`); return;
    }
    isMock().then(setMockState);
  }, []);

  // live alert: a new intent that needs approval appears (not while you're already on its card)
  const [allIntents, setAllIntents] = useState<Intent[]>([]);
  const [trust, setTrust] = useState<Trust | null>(null);
  usePollLocal(async () => {
    const [intents, t] = await Promise.all([listIntents(), getTrust().catch(() => null)]);
    setAllIntents(intents); setTrust(t);
    const waiting = intents.filter((i) => i.status === "needs_approval" || i.status === "pending");
    if (known.current === null) { known.current = new Set(waiting.map((i) => i.intent_id)); return; }
    const fresh = waiting.find((i) => !known.current!.has(i.intent_id));
    waiting.forEach((i) => known.current!.add(i.intent_id));
    if (fresh && !window.location.pathname.startsWith(`/approve/${fresh.intent_id}`)) {
      setAlert(fresh); navigator.vibrate?.([200, 100, 200]); beep();
    }
  });

  // ---------- assistant
  const [items, setItems] = useState<ContextItem[]>([]);
  const [phase, setPhase] = useState<Phase>("idle");
  const [panelOpen, setPanelOpen] = useState(false);
  const [seen, setSeen] = useState<ContextItem[]>([]);
  const [notes, setNotes] = useState<Note[]>([]);
  const [run, setRun] = useState<number | null>(null);
  const [q, setQ] = useState("");
  const [pending, setPending] = useState<string | null>(null);   // the question Celia is answering
  const [shown, setShown] = useState<Note | null>(null);          // an older answer picked with "Show on screen"
  const [err, setErr] = useState("");
  const [listening, setListening] = useState(false);
  const [slots, setSlots] = useState<Record<string, number>>({});
  const [path, setPath] = useState("");
  useEffect(() => { setPath(window.location.pathname); }, [screen]);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const hold = useRef<ReturnType<typeof setTimeout> | null>(null);
  const held = useRef(false);
  const taps = useRef<number[]>([]);

  // screens register in their own effects, which run before this one: read once now, then follow changes
  useEffect(() => { setItems(registry.items()); return registry.subscribe(() => setItems(registry.items())); }, [registry]);
  useEffect(() => {   // history resets per screen
    timers.current.forEach(clearTimeout); timers.current = [];
    setNotes([]); setSeen([]); setPhase("idle"); setPanelOpen(false); setRun(null); setErr(""); setPending(null); setShown(null);
  }, [screen]);

  const sweep = useCallback(() => {
    timers.current.forEach(clearTimeout); timers.current = [];
    const top0 = (appRef.current?.getBoundingClientRect().top ?? 0);
    const tops: Record<string, number> = {};
    for (const it of registry.items()) { const el = elFor(it.id); if (el) tops[it.id] = el.getBoundingClientRect().top - top0; }
    const plan = sweepSchedule(registry.items(), tops, SWEEP_PX, SWEEP_MS);
    setSeen([]); setPanelOpen(false); setErr("");
    if (reduced()) { setSeen(plan.map((p) => p.item)); setPhase("seen"); setPanelOpen(true); return; }
    setPhase("reading"); setRun(Date.now());
    plan.forEach(({ item, atMs }) => timers.current.push(setTimeout(() => setSeen((s) => [...s, item]), atMs)));
    timers.current.push(setTimeout(() => { setRun(null); setPhase("seen"); setPanelOpen(true); }, SWEEP_MS + 20));
  }, [registry]);

  // what Celia knows across the app; the screen's own items win when both describe the same request
  const app = useMemo(() => {
    const onScreen = new Set(items.map((i) => `${i.ref.kind}:${i.ref.id}`));
    return appItems(allIntents, trust).filter((i) => i.ref.kind !== "intent" || !onScreen.has(`intent:${i.ref.id}`));
  }, [allIntents, trust, items]);
  const note = shown ?? notes[notes.length - 1] ?? null;
  const submit = useCallback(async (question: string) => {
    const text = question.trim();
    if (!text || pending) return;
    setPhase("answering"); setErr(""); setPending(text); setQ("");
    try {
      // screens without their own context (receipt, submit, pay) ask as the inbox, the app-wide view
      const context = [...(seen.length ? seen : registry.items()), ...app];
      const r = await ask(screen ?? "inbox", context, text, notes.map((n) => ({ q: n.q, a: n.r.answer })).slice(-6));
      // the panel stays open: the answer joins the conversation and you can keep asking
      setNotes((ns) => [...ns, { q: text, r }].slice(-12)); setShown(null); setPhase("seen");
    } catch (e: any) { setErr(String(e?.message || e)); setQ(text); setPhase("error"); }
    finally { setPending(null); }
  }, [screen, seen, notes, registry, app, pending]);

  const listen = () => {
    const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SR) { setErr("Voice isn't supported in this browser. Type instead."); setPhase("seen"); setPanelOpen(true); return; }
    const rec = new SR(); rec.lang = "en-US"; rec.interimResults = false;
    rec.onresult = (e: any) => { const t = e.results[0][0].transcript; setQ(t); submit(t); };
    rec.onend = () => setListening(false);
    setListening(true); rec.start();
  };

  const down = () => { held.current = false; hold.current = setTimeout(() => { held.current = true; if (!panelOpen) sweep(); listen(); }, 500); };
  const up = () => {
    if (hold.current) clearTimeout(hold.current);
    if (held.current) return;
    const now = Date.now(); taps.current = [...taps.current.filter((t) => now - t < 600), now];
    if (taps.current.length >= 3) { taps.current = []; window.location.href = "/control"; return; }
    if (phase === "reading" || phase === "answering") return;
    if (panelOpen) { setPanelOpen(false); setPhase("idle"); return; }
    if (notes.length) { setPanelOpen(true); setPhase("seen"); return; }   // "tap to reopen"
    sweep();
  };

  const cite = useCallback((refId: string) => {
    const item = registry.items().find((i) => i.ref.id === refId || i.id === refId);
    const el = item ? elFor(item.id) : elFor(refId);
    if (!el) return;
    el.scrollIntoView({ behavior: reduced() ? "auto" : "smooth", block: "center" });
    el.classList.add("hl"); setTimeout(() => el.classList.remove("hl"), 1500);
  }, [registry]);

  // "Show on screen": close the chat and show that answer under the thing it's about (a refusal points at Approve)
  const show = useCallback((n: Note) => {
    setShown(n); setPanelOpen(false); setPhase("idle");
    if (n.r.refused === "action_not_allowed") setTimeout(() => elFor("btn_approve")?.scrollIntoView({ behavior: reduced() ? "auto" : "smooth", block: "center" }), 50);
  }, []);
  const citeFromChat = useCallback((refId: string) => { setPanelOpen(false); setPhase("idle"); setTimeout(() => cite(refId), 50); }, [cite]);

  const registerSlot = useCallback((anchor: string) => {
    setSlots((s) => ({ ...s, [anchor]: (s[anchor] || 0) + 1 }));
    return () => setSlots((s) => ({ ...s, [anchor]: Math.max(0, (s[anchor] || 1) - 1) }));
  }, []);

  // the note's anchor gets .hl while the note shows; a refusal makes the Approve button pulse
  const anchor = note && !note.r.refused ? note.r.anchor : null;
  const inFlow = !!(anchor && slots[anchor]);
  useEffect(() => {
    if (!anchor) return;
    const el = elFor(anchor);
    if (!el) return;
    el.classList.add("hl");
    el.scrollIntoView({ behavior: reduced() ? "auto" : "smooth", block: "center" });
    return () => el.classList.remove("hl");
  }, [anchor, note]);
  const refused = note?.r.refused === "action_not_allowed";
  useEffect(() => {
    if (!refused) return;
    const el = elFor("btn_approve");
    el?.classList.add("pulse");
    return () => el?.classList.remove("pulse");
  }, [refused, note]);

  const appState: AppState = { registry, screen, setScreen, mock, alert, dismissAlert: () => setAlert(null) };
  const assistant: AssistantState = useMemo(() => ({ phase, panelOpen, note, open: sweep, cite, registerSlot }),
    [phase, panelOpen, note, sweep, cite, registerSlot]);

  const label = alert ? "Celia needs you" : listening ? "Listening…" : phase === "reading" ? "Reading…"
    : phase === "answering" ? "Thinking…" : panelOpen ? `What I see · ${seen.length + app.length}`
    : notes.length ? `Celia · ${notes.length} message${notes.length > 1 ? "s" : ""} · tap to continue` : capsuleLine(allIntents);
  // Celia is app-wide: the capsule is on every screen except full-page single tasks (welcome, register, control, the call)
  const tabs = !!path && TAB_PATHS.test(path);
  const showCapsule = !!alert || !/^\/(welcome|register|control|call)(\/|$)/.test(path);
  // the screen's default questions you haven't asked yet, topped up with the last answer's follow-ups
  const asked = new Set(notes.map((n) => n.q.toLowerCase()));
  const chips = [...DEFAULT_Q[screen ?? "inbox"], ...(note?.r.followups || [])]
    .filter((c, n, all) => !asked.has(c.toLowerCase()) && all.indexOf(c) === n).slice(0, 3);

  return (
    <AppCtx.Provider value={appState}>
      <AssistantCtx.Provider value={assistant}>
        <div className={`app${tabs ? " has-tabs" : ""}`} ref={appRef}>
          {showCapsule && <Capsule label={label} thinking={phase === "reading" || phase === "answering"} expanded={panelOpen}
            needs={!!alert} onPointerDown={down} onPointerUp={up} onPointerLeave={() => hold.current && clearTimeout(hold.current)} />}
          <Sweep run={run} />
          {panelOpen && <WhatISeePanel items={seen} app={app} total={seen.length + app.length} q={q} setQ={setQ} onAsk={submit} chips={chips}
            pending={pending} err={err} notes={notes} onShow={show} onCite={citeFromChat}
            onClose={() => { setPanelOpen(false); setPhase("idle"); }} />}
          {note && !panelOpen && (refused || !inFlow) && <MarginNote note={note} pinned onCite={cite} />}
          <main>{children}</main>
          <SandboxTag mock={mock} />
          {tabs && <TabBar path={path} />}
        </div>
        {alert && <AlertView intent={alert} onReview={() => { const id = alert.intent_id; setAlert(null); window.location.href = `/approve/${id}`; }}
          onLater={() => setAlert(null)} />}
      </AssistantCtx.Provider>
    </AppCtx.Provider>
  );
}

function usePollLocal(fn: () => Promise<void>) {
  useEffect(() => {
    let stop = false, timer: ReturnType<typeof setTimeout>;
    const tick = async () => {
      if (!stop && document.visibilityState === "visible") { try { await fn(); } catch { /* keep polling */ } }
      if (!stop) timer = setTimeout(tick, 2000);
    };
    tick();
    return () => { stop = true; clearTimeout(timer); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
}
