// Screen context: what is on the current screen, for the assistant. Pure logic (tested in _tests);
// the React provider in _ui/ContextProvider.tsx wraps it.
import type { ContextItem, Intent, Trust } from "./types";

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

const usdc = (c: number) => `$${(c / 100).toLocaleString("en-US", { minimumFractionDigits: c % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;
const KIND: Record<string, string> = { write_off: "Write-off", payment_plan: "Payment plan", discount: "Discount" };
const kindOf = (i: Intent) => i.kind ?? (i.terms && "write_off_cents" in i.terms ? "write_off" : "discount_pct" in (i.terms || {}) ? "discount" : "payment_plan");
const isOpen = (i: Intent) => i.status === "pending" || i.status === "needs_approval";

/** What Celia knows across the whole app, whatever screen you're on: every request that needs you,
 *  her limit and any raise waiting for you. Ids start with "app_" so they never clash with a screen's items. */
export function appItems(intents: Intent[], trust: Trust | null): ContextItem[] {
  const out: ContextItem[] = [];
  for (const i of intents.filter(isOpen)) out.push({ id: `app_${i.intent_id}`, label: i.customer_name || i.customer_id,
    value: `${KIND[kindOf(i)]} · ${usdc(i.total_cents)} · needs you`, source: "ledger", ref: { kind: "intent", id: i.intent_id } });
  if (trust) {
    out.push({ id: "app_limit", label: "Celia's limit", value: `acts alone up to ${usdc(trust.limit_cents)}`, source: "trust", ref: { kind: "trust", id: "current" } });
    if (trust.pending_promotion) out.push({ id: "app_promotion", label: "Raise waiting for you",
      value: `to ${usdc(trust.pending_promotion.proposed_ceiling_cents)}`, source: "trust", ref: { kind: "trust", id: "current" } });
  }
  const done = intents.filter((i) => !isOpen(i)).length;
  if (done) out.push({ id: "app_handled", label: "Handled", value: `${done} request${done > 1 ? "s" : ""} signed, declined or auto-approved`,
    source: "ledger", ref: { kind: "ledger", id: "recent" } });
  return out;
}

/** The capsule's resting line: about the app, not the page. */
export function capsuleLine(intents: Intent[]): string {
  const n = intents.filter(isOpen).length;
  return n ? `Celia · ${n} need${n > 1 ? "" : "s"} you` : "Celia · all handled";
}
