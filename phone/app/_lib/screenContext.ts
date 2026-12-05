// Screen context: what is on the current screen, for the assistant. Pure logic (tested in _tests);
// the React provider in _ui/ContextProvider.tsx wraps it.
import type { ContextItem } from "./types";

export class Registry {
  private byOwner = new Map<string, ContextItem[]>();
  private listeners = new Set<() => void>();

  set(owner: string, items: ContextItem[]) { this.byOwner.set(owner, items); this.emit(); }
  remove(owner: string) { if (this.byOwner.delete(owner)) this.emit(); }
  items(): ContextItem[] {
    const seen = new Set<string>();
    const out: ContextItem[] = [];
    for (const list of this.byOwner.values()) for (const it of list) if (!seen.has(it.id)) { seen.add(it.id); out.push(it); }
    return out;
  }
  subscribe(fn: () => void) { this.listeners.add(fn); return () => { this.listeners.delete(fn); }; }
  private emit() { this.listeners.forEach((f) => f()); }
}

/** When the sweep line reaches each item: items with no element on the page are left out, so the
 *  panel (and the request) holds exactly the items the line passed. tops = page y of each element. */
export function sweepSchedule(items: ContextItem[], tops: Record<string, number | undefined>, pageHeight: number,
                              durationMs = 700): { item: ContextItem; atMs: number }[] {
  const h = Math.max(pageHeight, 1);
  return items
    .filter((it) => typeof tops[it.id] === "number")
    .map((it) => ({ item: it, atMs: Math.round(Math.min(1, Math.max(0, (tops[it.id] as number) / h)) * durationMs) }))
    .sort((a, b) => a.atMs - b.atMs || a.item.id.localeCompare(b.item.id));
}
