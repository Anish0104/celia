"use client";
import { useCallback, useEffect, useState } from "react";

// Light by default; the visitor's choice is remembered in localStorage (wrapped: private modes throw).
export type Theme = "light" | "dark";
export const THEME_KEY = "celia-theme";

/** Runs in <head> before first paint, so there is no flash of the wrong theme. */
export const THEME_BOOT = `try{var t=localStorage.getItem("${THEME_KEY}");document.documentElement.dataset.theme=t==="dark"?"dark":"light"}catch(e){document.documentElement.dataset.theme="light"}`;

const read = (): Theme =>
  typeof document !== "undefined" && document.documentElement.dataset.theme === "dark" ? "dark" : "light";

/** The current theme, kept in sync with <html data-theme> (any component can toggle it). */
export function useTheme(): [Theme, () => void] {
  const [theme, setTheme] = useState<Theme>("light");
  useEffect(() => {
    setTheme(read());
    const obs = new MutationObserver(() => setTheme(read()));
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    return () => obs.disconnect();
  }, []);
  const toggle = useCallback(() => {
    const next: Theme = read() === "dark" ? "light" : "dark";
    const apply = () => {
      document.documentElement.dataset.theme = next;
      try { localStorage.setItem(THEME_KEY, next); } catch {}
    };
    // 300 ms cross-fade where the browser supports view transitions (CSS sets the duration)
    const d = document as any;
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
    if (d.startViewTransition && !reduce) {
      try { d.startViewTransition(apply); } catch { apply(); }
    } else apply();
  }, []);
  return [theme, toggle];
}
