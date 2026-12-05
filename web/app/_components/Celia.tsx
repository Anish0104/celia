"use client";
import dynamic from "next/dynamic";
import { Component, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useReducedMotion } from "framer-motion";
import { celiaCue, celiaLabel, onCeliaCue, type Cue, type Mood } from "@/lib/celia";
import { useTheme } from "@/lib/theme";
import CeliaSVG from "./CeliaSVG";

export type { Mood } from "@/lib/celia";

// Celia, everywhere she appears. The 2D drawing shows first; the real-time 3D character (only with
// WebGL and without prefers-reduced-motion) loads on the visitor's first interaction, or after a few
// idle seconds, so first paint stays light, then cross-fades in. Once loaded, her canvas stays
// mounted for good: off screen it only stops rendering, and the 2D drawing comes back only if the
// GPU actually drops the WebGL context (until it is restored).
const Celia3D = dynamic(() => import("./Celia3D"), { ssr: false, loading: () => null });

export const CELIA_SIZE = { hero: 300, medium: 180, small: 96 } as const;

const EVENTS = ["pointermove", "pointerdown", "scroll", "keydown", "touchstart", "wheel"] as const;
const LOAD_IDLE_MS = 8000;
let started = false;
const waiting = new Set<() => void>();
/** Run `go` once 3D should start (shared by every Celia on the page). Returns a cleanup. */
function when3D(go: () => void) {
  if (started) { go(); return () => {}; }
  waiting.add(go);
  const start = () => {
    if (started) return;
    started = true;
    EVENTS.forEach((e) => window.removeEventListener(e, start));
    clearTimeout(timer);
    waiting.forEach((f) => f());
    waiting.clear();
  };
  EVENTS.forEach((e) => window.addEventListener(e, start, { passive: true, once: true }));
  const timer = setTimeout(start, LOAD_IDLE_MS);
  return () => { waiting.delete(go); };
}

let webgl: boolean | null = null;
/** Checked once per page load; the probe context is released right away (browsers cap live contexts).
 *  WebGL2 only: three.js no longer supports WebGL1, so a WebGL1-only device (older iPhones) gets the 2D Celia. */
function hasWebGL() {
  if (webgl !== null) return webgl;
  try {
    const c = document.createElement("canvas");
    const g = c.getContext("webgl2") as WebGL2RenderingContext | null;
    webgl = !!g;
    g?.getExtension("WEBGL_lose_context")?.loseContext();
  } catch {
    webgl = false;
  }
  return webgl;
}

/** If the 3D Celia throws (WebGL context can't be created, a shader fails, her chunk fails to load),
 *  she falls back to the 2D drawing instead of taking the page down. */
class Fallback2D extends Component<{ onFail: () => void; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(e: unknown) {
    webgl = false; // the other Celias on the page stay 2D too
    console.warn("Celia 3D unavailable, showing 2D:", e instanceof Error ? e.message : e);
    this.props.onFail();
  }
  render() { return this.state.failed ? null : this.props.children; }
}

// ---- page-wide: no input for 45 s -> she gets sleepy; any input wakes her (with a stretch)
const SLEEP_MS = 45_000;
const drowsyFns = new Set<(d: boolean) => void>();
let drowsy = false;
let activityOn = false;
function watchActivity() {
  if (activityOn) return;
  activityOn = true;
  let last = Date.now();
  const wake = () => {
    last = Date.now();
    if (drowsy) { drowsy = false; drowsyFns.forEach((f) => f(false)); }
  };
  ["pointermove", "pointerdown", "keydown", "wheel", "touchstart", "scroll"].forEach((e) => window.addEventListener(e, wake, { passive: true }));
  setInterval(() => {
    if (!drowsy && !document.hidden && Date.now() - last > SLEEP_MS) { drowsy = true; drowsyFns.forEach((f) => f(true)); }
  }, 1000);
}

// ---- page-wide: hovering a money number makes her glance at it
const MONEY = /[$€£]\s?\d/;
let moneyOn = false;
function watchMoney() {
  if (moneyOn) return;
  moneyOn = true;
  let lastEl: Element | null = null;
  window.addEventListener("pointerover", (e) => {
    if (e.pointerType === "touch") return;
    let el = e.target as Element | null;
    // the smallest element (or one of its two parents) whose whole text is short and holds an amount
    for (let i = 0; el && i < 3; i++, el = el.parentElement) {
      const t = el.textContent ?? "";
      if (t.length > 48) { el = null; break; }
      if (MONEY.test(t)) break;
    }
    if (!el || !MONEY.test(el.textContent ?? "") || el.closest("[data-celia]")) { lastEl = null; return; }
    if (el === lastEl) return;
    lastEl = el;
    const r = el.getBoundingClientRect();
    celiaCue({ kind: "look", x: r.left + r.width / 2, y: r.top + r.height / 2, ms: 1100 });
  }, { passive: true });
}

function makeBus(): EventTarget {
  try { return new EventTarget(); } catch {
    const m: Record<string, Set<EventListener>> = {};
    return {
      addEventListener(t: string, f: EventListenerOrEventListenerObject | null) {
        if (typeof f === "function") (m[t] ||= new Set()).add(f);
      },
      removeEventListener(t: string, f: EventListenerOrEventListenerObject | null) {
        if (typeof f === "function") m[t]?.delete(f);
      },
      dispatchEvent(e: Event) {
        m[e.type]?.forEach((f) => { try { f(e); } catch {} });
        return true;
      },
    } as unknown as EventTarget;
  }
}

export default function Celia({ mood = "idle", tier, size = "medium", className }: {
  mood?: Mood; tier?: number | null; size?: keyof typeof CELIA_SIZE | number; className?: string;
}) {
  const px = typeof size === "number" ? size : CELIA_SIZE[size];
  const t = Math.max(0, Math.min(3, Math.floor(tier ?? 0)));
  const [theme] = useTheme();
  const reduced = useReducedMotion();
  // applied after mount, so the first client render matches the server's HTML (no hydration mismatch)
  const [still, setStill] = useState(false);
  useEffect(() => setStill(!!reduced), [reduced]);
  const [want3D, setWant3D] = useState(false);
  const [ready, setReady] = useState(false);
  const [lost, setLost] = useState(false);
  const [sleepy, setSleepy] = useState(false);
  const bus = useMemo(() => makeBus(), []);
  const send = (cue: Cue) => {
    try { bus.dispatchEvent(new CustomEvent<Cue>("cue", { detail: cue })); } catch {}
  };

  // 3D: decided once (reduced motion turns it off; nothing else ever unmounts it)
  useEffect(() => {
    if (reduced || !hasWebGL()) { setWant3D(false); return; }
    return when3D(() => setWant3D(true));
  }, [reduced]);

  // page-wide cues reach this Celia
  useEffect(() => onCeliaCue(send), [bus]); // eslint-disable-line react-hooks/exhaustive-deps

  // sleepy after 45 s without input (only when she is otherwise just idle); waking up stretches
  useEffect(() => {
    watchActivity();
    watchMoney();
    const on = (d: boolean) => setSleepy(d);
    drowsyFns.add(on);
    return () => { drowsyFns.delete(on); };
  }, []);
  const shown: Mood = sleepy && mood === "idle" ? "sleepy" : mood;
  const wasDozing = useRef(false);
  useEffect(() => {
    if (wasDozing.current && shown !== "sleepy") send({ kind: "stretch" });
    wasDozing.current = sleepy && mood === "idle";
  }, [shown]); // eslint-disable-line react-hooks/exhaustive-deps

  // idle: every ~8 s she looks around or does a tiny bounce
  useEffect(() => {
    if (shown !== "idle" || reduced) return;
    let timer: ReturnType<typeof setTimeout>;
    const next = () => {
      timer = setTimeout(() => {
        if (!document.hidden) send({ kind: "idle", what: Math.random() < 0.55 ? "look" : "bounce" });
        next();
      }, 6500 + Math.random() * 3000);
    };
    next();
    return () => clearTimeout(timer);
  }, [shown, reduced]); // eslint-disable-line react-hooks/exhaustive-deps

  const show3D = want3D && ready && !lost;
  return (
    <div className={className} role="img" aria-label={celiaLabel(shown, t)} data-celia=""
      onClick={() => send({ kind: "poke" })} onDoubleClick={() => send({ kind: "spin" })}
      style={{ position: "relative", width: px, height: px, flex: "none", cursor: "pointer", WebkitTapHighlightColor: "transparent", userSelect: "none" }}>
      <div style={{ position: "absolute", inset: 0, opacity: show3D ? 0 : 1, transition: "opacity .5s ease" }} aria-hidden>
        <CeliaSVG mood={shown} tier={t} size={px} dark={theme === "dark"} still={still} bus={bus} />
      </div>
      {want3D && (
        <div style={{ position: "absolute", inset: 0, opacity: show3D ? 1 : 0, transition: "opacity .5s ease" }}>
          <Fallback2D onFail={() => { setReady(false); setWant3D(false); }}>
            <Celia3D mood={shown} dark={theme === "dark"} size={px} bus={bus}
              onReady={() => setReady(true)}
              onLost={() => setLost(true)}
              onRestored={() => setLost(false)}
              onFail={() => { webgl = false; setReady(false); setWant3D(false); }} />
          </Fallback2D>
        </div>
      )}
    </div>
  );
}
