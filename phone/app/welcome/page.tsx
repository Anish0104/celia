"use client";
// /welcome: the entrance. Step 0, hold to wake Celia (Face ID style). Step 1, meet her. Leaving step 1 by either
// button sets localStorage celia_onboarded=1. The inbox sends you here each time the app is opened (once per visit).
import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from "react";
import Celia from "../_ui/Celia";
import TrustRings from "../_ui/TrustRings";
import { useBlink } from "../_ui/useBlink";
import { askTiltPermission, useEyeFollow } from "../_ui/useEyeFollow";

const HOLD_MS = 1200;
const root: CSSProperties = { position: "fixed", top: 0, bottom: 0, left: "50%", transform: "translateX(-50%)", width: "100%", maxWidth: 430,
  background: "#FFFFFF", overflow: "hidden", zIndex: 30 };
const centerX: CSSProperties = { position: "absolute", left: "50%", transform: "translateX(-50%)" };
const roundBtn: CSSProperties = { position: "relative", borderRadius: "50%", border: 0, padding: 0, background: "transparent",
  display: "grid", placeItems: "center" };

/** The layout is drawn for an 844px-tall phone. Shorter screens scale every position and size by height / 844,
 *  so the composition shrinks evenly instead of overlapping. Returns [scale, screen height]. */
function useFit(): [number, number] {
  const [fit, setFit] = useState<[number, number]>([1, 844]);
  useEffect(() => {
    const on = () => setFit([Math.min(1, window.innerHeight / 844), window.innerHeight]);
    on(); window.addEventListener("resize", on); return () => window.removeEventListener("resize", on);
  }, []);
  return fit;
}

function Words({ text, start, step }: { text: string; start: number; step: number }) {
  return <>{text.split(" ").map((w, i) => (
    <span key={i}><span className="w" style={{ animationDelay: `${start + i * step}s` }}>{w}</span>{" "}</span>))}</>;
}

export default function Welcome() {
  const [step, setStep] = useState<0 | 1>(0);
  // seen this visit: going back to the inbox won't bounce here again until the app is opened anew
  useEffect(() => { try { sessionStorage.setItem("celia_welcomed", "1"); } catch { /* private mode */ } }, []);
  return step === 0 ? <Wake onContinue={() => setStep(1)} /> : <Meet />;
}

function Wake({ onContinue }: { onContinue: () => void }) {
  const [state, setState] = useState<"asleep" | "holding" | "awake">("asleep");
  const awake = state === "awake";
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const wokeAt = useRef(0);
  const [blinking, blink] = useBlink();
  const [k, H] = useFit();
  const { fx, fy, onPointerMove } = useEyeFollow((350 * k) / H, awake);   // Celia's center: top 250 + half of 200
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);

  const start = () => {
    if (state !== "asleep") return;
    askTiltPermission();
    setState("holding");
    timer.current = setTimeout(() => {
      timer.current = null; wokeAt.current = Date.now(); setState("awake");
      try { navigator.vibrate?.([18, 40, 18]); } catch { /* no vibration */ }
    }, HOLD_MS);
  };
  const cancel = () => {
    if (state !== "holding") return;
    if (timer.current) clearTimeout(timer.current);
    timer.current = null; setState("asleep");
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key !== " " && e.key !== "Enter") return;
    if (!awake) e.preventDefault();     // no scroll, no click while holding
    if (!e.repeat) start();
  };
  const onKeyUp = (e: KeyboardEvent) => { if (e.key === " " || e.key === "Enter") cancel(); };
  // the release that woke her also fires a click: only later taps blink
  const onClick = () => { if (awake && Date.now() - wokeAt.current > 350) blink(); };

  return (
    <div style={root} onPointerMove={onPointerMove}>
      <div className="iri-glow" style={{ width: 380 * k, height: 380 * k, left: "50%", top: 350 * k, transform: "translate(-50%,-50%)" }} />
      <p className="mono" style={{ ...centerX, top: 70 * k, margin: 0, fontSize: 11, letterSpacing: ".14em", color: "var(--ink-soft)", whiteSpace: "nowrap" }}>
        CELIA · {awake ? "ONLINE" : "ASLEEP"}</p>
      <button type="button" className="holdbtn" aria-label={awake ? "Tap Celia" : "Press and hold to wake Celia"}
        style={{ ...roundBtn, ...centerX, top: 250 * k, width: 200 * k, height: 200 * k }}
        onPointerDown={start} onPointerUp={cancel} onPointerLeave={cancel} onPointerCancel={cancel}
        onKeyDown={onKeyDown} onKeyUp={onKeyUp} onClick={onClick} onContextMenu={(e) => e.preventDefault()}>
        <TrustRings size={170 * k} lit={awake} />
        {!awake && <div className={`holdring${state === "holding" ? " filling" : ""}`} />}
        <Celia size={170 * k} mood={awake ? "idle" : "sleep"} className={`${awake ? "follow" : ""}${blinking ? " blinknow" : ""}`}
          style={{ "--ex": fx, "--ey": fy } as CSSProperties} />
      </button>
      <div style={{ position: "absolute", top: 560 * k, left: 24, right: 24, textAlign: "center" }} aria-live="polite">
        {!awake ? <>
          <p style={{ margin: 0, fontSize: 17, fontWeight: 500 }}>{state === "holding" ? "Keep holding…" : "Press and hold to wake her"}</p>
          <p className="muted" style={{ margin: "6px 0 0", fontSize: 14 }}>Like Face ID. Let go to cancel.</p>
        </> : <>
          <h1 style={{ margin: 0, fontSize: 40 * Math.max(k, 0.85), fontWeight: 300, letterSpacing: "-0.02em", lineHeight: 1.1 }}>
            <Words text="Hi. I'm Celia." start={0.5} step={0.12} /></h1>
          <p className="mono up12" style={{ margin: "12px 0 0", fontSize: "min(11px, 2.7vw)", letterSpacing: ".14em", whiteSpace: "nowrap", animationDelay: "1s" }}>
            BOLD ENOUGH TO ACT · SAFE ENOUGH TO TRUST</p>
        </>}
      </div>
      {awake && <div className="up12" style={{ position: "absolute", left: 24, right: 24, bottom: 56 * k, animationDelay: "1.3s" }}>
        <button type="button" className="btn" onClick={onContinue}>Continue</button>
        <p className="muted" style={{ margin: "12px 0 0", fontSize: 12, textAlign: "center" }}>Move your finger — she&apos;s watching. Tap her to say hi.</p>
      </div>}
    </div>
  );
}

function Meet() {
  const [blinking, blink] = useBlink();
  const [drawKey, setDrawKey] = useState(0);
  const [k] = useFit();
  const { fx, fy, onPointerMove } = useEyeFollow(0.31, true);
  const go = (to: string) => { try { localStorage.setItem("celia_onboarded", "1"); } catch { /* private mode */ } window.location.assign(to); };   // a full load, so ?mock=1 reaches the whole app
  const tap = () => {
    askTiltPermission(); blink(); setDrawKey((k) => k + 1);
    try { navigator.vibrate?.(12); } catch { /* no vibration */ }
  };
  return (
    <div style={root} onPointerMove={onPointerMove}>
      <div style={{ position: "absolute", top: 70 * k, bottom: 48 * k + 122, left: 24, right: 24, display: "flex", flexDirection: "column" }}>
        <div style={{ textAlign: "center" }}><span className="bracket">Meet</span></div>
        <div style={{ flex: 1, display: "grid", placeItems: "center", minHeight: 170 * k }}>
          <button type="button" aria-label="Tap Celia" onClick={tap} style={{ ...roundBtn, width: 150 * k, height: 150 * k, cursor: "pointer" }}>
            <TrustRings size={130 * k} lit drawKey={drawKey} />
            <Celia size={130 * k} mood="idle" className={`follow${blinking ? " blinknow" : ""}`} style={{ "--ex": fx, "--ey": fy } as CSSProperties} />
          </button>
        </div>
        <h1 style={{ margin: 0, fontSize: 34 * Math.max(k, 0.82), fontWeight: 300, letterSpacing: "-0.02em", lineHeight: 1.12 }}>
          <Words text="Meet Celia. She checks every move your finance AI makes before any money moves." start={0.3} step={0.07} /></h1>
        <p className="muted up12" style={{ margin: `${14 * k}px 0 0`, fontSize: 16 * Math.max(k, 0.9), animationDelay: "1s" }}>
          Emails only fill in a form. Above her limit, nothing moves until you sign.</p>
      </div>
      <div style={{ position: "absolute", left: 24, right: 24, bottom: 48 * k, display: "grid", gap: 8 }}>
        <button type="button" className="btn" onClick={() => go("/register")}>Become the CFO</button>
        <button type="button" className="btn text" onClick={() => go("/?mock=1")}>Explore in demo mode</button>
      </div>
    </div>
  );
}
