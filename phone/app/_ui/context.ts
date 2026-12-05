"use client";
// Shared state: the app (mock mode, screen, live alert) and the assistant (phase, panel, current note).
import { createContext, useContext, useEffect, useRef } from "react";
import type { Registry } from "../_lib/screenContext";
import type { ContextItem, Intent, ScreenName } from "../_lib/types";
import type { Note } from "./MarginNote";

export type Phase = "idle" | "reading" | "seen" | "answering" | "error";
export interface AppState {
  registry: Registry; screen: ScreenName | null; setScreen: (s: ScreenName | null) => void;
  mock: boolean | null; alert: Intent | null; dismissAlert: () => void;
}
export interface AssistantState {
  phase: Phase; panelOpen: boolean; note: Note | null;
  open: () => void;                               // "Ask Celia": sweep, then the panel
  cite: (refId: string) => void;                  // scroll to a cited item and outline it for 1.5 s
  registerSlot: (anchor: string) => () => void;   // NoteSlot: a note for this anchor renders in the flow here
}

export const AppCtx = createContext<AppState | null>(null);
export const AssistantCtx = createContext<AssistantState | null>(null);
export const useApp = () => { const c = useContext(AppCtx); if (!c) throw new Error("inside AppShell only"); return c; };
export const useAssistant = () => { const c = useContext(AssistantCtx); if (!c) throw new Error("inside AppShell only"); return c; };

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
