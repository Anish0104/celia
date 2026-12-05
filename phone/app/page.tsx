"use client";
import { useEffect, useState } from "react";
import { customerName } from "./_lib/approval";
import { getTrust, listIntents } from "./_lib/client";
import { usd } from "./_lib/format";
import type { ContextItem, Intent, Trust } from "./_lib/types";
import { usePoll, useScreenContext } from "./_ui/AppShell";
import Guide from "./_ui/Guide";
import { greeting, InboxView, kindText, statusText } from "./_views/views";

// /: the inbox. Polls every 2 s.
export default function Inbox() {
  const [intents, setIntents] = useState<Intent[]>([]);
  const [trust, setTrust] = useState<Trust | null>(null);
  const [at, setAt] = useState<number | null>(null);
  const [now, setNow] = useState(Date.now());
  const [hello, setHello] = useState("Morning, CFO.");
  // every time the app is opened (a new tab or a fresh launch), start at the entrance; once per visit
  useEffect(() => {
    let welcomed = true;
    try { welcomed = sessionStorage.getItem("celia_welcomed") === "1"; } catch { /* private mode: skip it */ }
    if (!welcomed) window.location.replace(`/welcome${window.location.search}`);
  }, []);
  useEffect(() => { setHello(greeting()); const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);
  usePoll(async () => { const [i, t] = await Promise.all([listIntents(), getTrust()]); setIntents(i); setTrust(t); setAt(Date.now()); }, 2000);
  const items: ContextItem[] = [
    ...(trust ? [{ id: "limit_strip", label: "Limit", value: `Celia can act alone up to ${usd(trust.limit_cents)}`, source: "trust" as const, ref: { kind: "trust", id: "current" } }] : []),
    ...intents.map((i) => ({ id: `row_${i.intent_id}`, label: customerName(i), value: `${kindText(i)} · ${usd(i.total_cents)} · ${statusText(i.status)}`,
      source: "screen" as const, ref: { kind: "intent", id: i.intent_id } })),
  ];
  useScreenContext("inbox", items);
  const waiting = intents.filter((i) => i.status === "needs_approval" || i.status === "pending").length;
  return <InboxView intents={intents} trust={trust} hello={hello} guide={<Guide waiting={waiting} />} updatedAgo={at === null ? null : Math.max(0, Math.round((now - at) / 1000))} />;
}
