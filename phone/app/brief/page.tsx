"use client";
import { useEffect, useState } from "react";
import { getBrief } from "../_lib/client";
import { usd } from "../_lib/format";
import type { Brief, ContextItem } from "../_lib/types";
import { useScreenContext } from "../_ui/AppShell";
import { BriefView } from "../_views/views";

export default function BriefPage() {
  const [b, setB] = useState<(Brief & { illustrative?: boolean }) | null>(null);
  useEffect(() => { getBrief().then(setB); }, []);
  const ref = { kind: "brief", id: b?.run_id ?? "latest" };
  const items: ContextItem[] = b ? [
    { id: "summary", label: "Overnight", value: `${b.auto_approved} alone · ${b.sent_to_you} to you · ${b.scams_blocked} scams blocked`, source: "screen", ref },
    ...b.top.slice(0, 3).map((t, n) => ({ id: `top_${n + 1}`, label: t.customer, value: `${usd(t.amount_cents)} · ${t.why}`, source: "screen" as const, ref: { kind: "intent", id: t.intent_id } })),
  ] : [];
  useScreenContext("brief", items);
  return b ? <BriefView brief={b} /> : <div className="scr"><p className="muted">Loading…</p></div>;
}
