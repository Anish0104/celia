"use client";
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { AnimatePresence, motion } from "framer-motion";
import Celia from "../_components/Celia";
import TrustRings from "../_components/TrustRings";
import type { Mood } from "@/lib/celia";

// The story's stage: one Celia, sticky beside the sections. Each section says what she should look
// like and say while it is on screen (always derived from real state); the stage shows the line of
// the section in view. Arrow keys and the demo pill move between sections.
export const SECTIONS = ["intro", "case", "think", "call", "approve", "trust", "fool", "closing"] as const;
export type SectionId = (typeof SECTIONS)[number];
export type Say = { mood: Mood; line: string; sub?: string; tier?: number | null };

type Stage = { report: (id: SectionId, say: Say) => void; active: SectionId; go: (dir: 1 | -1) => void };
const Ctx = createContext<Stage | null>(null);

export function StageProvider({ children }: { children: ReactNode }) {
  const [says, setSays] = useState<Partial<Record<SectionId, Say>>>({});
  const [active, setActive] = useState<SectionId>("intro");
  const activeRef = useRef<SectionId>("intro");

  const report = useCallback((id: SectionId, say: Say) => {
    setSays((s) => {
      const prev = s[id];
      if (prev && prev.mood === say.mood && prev.line === say.line && prev.sub === say.sub && prev.tier === say.tier) return s;
      return { ...s, [id]: say };
    });
  }, []);

  // the section in view: the last one whose top has passed 40% of the viewport
  useEffect(() => {
    const pick = () => {
      const mark = window.innerHeight * 0.4;
      let cur: SectionId = "intro";
      for (const id of SECTIONS) {
        const el = document.getElementById(id);
        if (el && el.getBoundingClientRect().top <= mark) cur = id;
      }
      // the closing line is short: at the very bottom of the page it is the one in view
      if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4) cur = SECTIONS[SECTIONS.length - 1];
      if (cur !== activeRef.current) { activeRef.current = cur; setActive(cur); }
    };
    pick();
    window.addEventListener("scroll", pick, { passive: true });
    window.addEventListener("resize", pick);
    return () => { window.removeEventListener("scroll", pick); window.removeEventListener("resize", pick); };
  }, []);

  const go = useCallback((dir: 1 | -1) => {
    const i = SECTIONS.indexOf(activeRef.current);
    const next = SECTIONS[Math.max(0, Math.min(SECTIONS.length - 1, i + dir))];
    document.getElementById(next)?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, []);

  // arrow keys (not while typing or using a slider)
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.closest("input, textarea, select, [contenteditable=true]") || t.getAttribute("role") === "slider")) return;
      if (e.key === "ArrowDown" || e.key === "ArrowRight") { e.preventDefault(); go(1); }
      if (e.key === "ArrowUp" || e.key === "ArrowLeft") { e.preventDefault(); go(-1); }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [go]);

  return <Ctx.Provider value={{ report, active, go }}><StageSays.Provider value={says}>{children}</StageSays.Provider></Ctx.Provider>;
}

const StageSays = createContext<Partial<Record<SectionId, Say>>>({});

export function useStage() {
  const s = useContext(Ctx);
  if (!s) throw new Error("useStage outside StageProvider");
  return s;
}

/** A section tells the stage what Celia should look like while it is in view. */
export function useSay(id: SectionId, say: Say) {
  const { report } = useStage();
  useEffect(() => { report(id, say); }, [id, say.mood, say.line, say.sub, say.tier, report]); // eslint-disable-line react-hooks/exhaustive-deps
}

export function useNarrow(query = "(max-width: 960px)") {
  const [narrow, setNarrow] = useState(false);
  useEffect(() => {
    const m = window.matchMedia(query);
    const on = () => setNarrow(m.matches);
    on();
    // Safari before 14 only has the old addListener/removeListener
    if (m.addEventListener) m.addEventListener("change", on); else m.addListener(on);
    return () => { if (m.removeEventListener) m.removeEventListener("change", on); else m.removeListener(on); };
  }, [query]);
  return narrow;
}

const STAGE_PX = 240;

/** The sticky Celia and her line. On narrow screens she floats small (72px) in the corner. */
export function StageCelia({ fallbackTier }: { fallbackTier?: number | null }) {
  const { active } = useStage();
  const says = useContext(StageSays);
  const narrow = useNarrow();
  const say = says[active] ?? says.intro ?? { mood: "idle" as Mood, line: "" };
  const tier = say.tier ?? fallbackTier ?? 0;
  return (
    <aside className={`story-aside ${active === "intro" ? "away" : ""}`} aria-live="polite">
      <div className="sticky">
        <div className="who">
          {!narrow && <TrustRings tier={tier} size={STAGE_PX} />}
          <Celia mood={say.mood} tier={tier} size={narrow ? 72 : STAGE_PX} />
        </div>
        <AnimatePresence mode="wait">
          {say.line && (
            <motion.div key={say.line} className="bubble" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }} transition={{ duration: 0.25 }}>
              {say.line}
              {say.sub && <span className="sub">{say.sub}</span>}
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </aside>
  );
}
