"use client";
import dynamic from "next/dynamic";
import { useEffect, useState } from "react";
import { useReducedMotion } from "framer-motion";
import { celiaLabel, type Mood } from "@/lib/celia";
import { useTheme } from "@/lib/theme";
import CeliaSVG from "./CeliaSVG";

export type { Mood } from "@/lib/celia";

// Celia, everywhere she appears. The 2D drawing shows first; the real-time 3D character (only with
// WebGL and without prefers-reduced-motion) loads on the visitor's first interaction, or after a few
// idle seconds, so first paint stays light, then cross-fades in.
const Celia3D = dynamic(() => import("./Celia3D"), { ssr: false, loading: () => null });

export const CELIA_SIZE = { hero: 300, medium: 180, small: 96 } as const;

const EVENTS = ["pointermove", "pointerdown", "scroll", "keydown", "touchstart", "wheel"] as const;
const IDLE_MS = 8000;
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
  const timer = setTimeout(start, IDLE_MS);
  return () => { waiting.delete(go); };
}

function hasWebGL() {
  try {
    const c = document.createElement("canvas");
    return !!(c.getContext("webgl2") || c.getContext("webgl"));
  } catch {
    return false;
  }
}

export default function Celia({ mood = "idle", tier, size = "medium", className }: {
  mood?: Mood; tier?: number | null; size?: keyof typeof CELIA_SIZE | number; className?: string;
}) {
  const px = typeof size === "number" ? size : CELIA_SIZE[size];
  const t = Math.max(0, Math.min(3, Math.floor(tier ?? 0)));
  const [theme] = useTheme();
  const reduced = useReducedMotion();
  const [want3D, setWant3D] = useState(false);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (reduced || !hasWebGL()) { setWant3D(false); setReady(false); return; }
    return when3D(() => setWant3D(true));
  }, [reduced]);

  return (
    <div className={className} role="img" aria-label={celiaLabel(mood, t)}
      style={{ position: "relative", width: px, height: px, flex: "none" }}>
      <div style={{ position: "absolute", inset: 0, opacity: ready ? 0 : 1, transition: "opacity .5s ease" }} aria-hidden>
        <CeliaSVG mood={mood} tier={t} size={px} dark={theme === "dark"} still={!!reduced} />
      </div>
      {want3D && (
        <div style={{ position: "absolute", inset: 0, opacity: ready ? 1 : 0, transition: "opacity .5s ease" }}>
          <Celia3D mood={mood} tier={t} dark={theme === "dark"} size={px} onReady={() => setReady(true)}
            onLost={() => { setReady(false); setWant3D(false); }} />
        </div>
      )}
    </div>
  );
}
