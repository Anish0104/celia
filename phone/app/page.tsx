"use client";
import { useEffect, useState } from "react";
import { customerName } from "./_lib/approval";
import { getTrust, listIntents } from "./_lib/client";
import { usd } from "./_lib/format";
import type { ContextItem, Intent, Trust } from "./_lib/types";
import { usePoll, useScreenContext } from "./_ui/AppShell";
import { greeting, InboxView, kindText, statusText } from "./_views/views";

// /: the inbox. Polls every 2 s.
export default function Inbox() {
  const [intents, setIntents] = useState<Intent[]>([]);
  const [trust, setTrust] = useState<Trust | null>(null);
  const [at, setAt] = useState<number | null>(null);
  const [now, setNow] = useState(Date.now());
  const [hello, setHello] = useState("Morning, CFO.");
  // first launch: the entrance at /welcome, until it sets celia_onboarded
  useEffect(() => {
    let onboarded = true;
    try { onboarded = localStorage.getItem("celia_onboarded") === "1"; } catch { /* private mode: skip it */ }
    if (!onboarded) window.location.replace(`/welcome${window.location.search}`);
  }, []);
  useEffect(() => { setHello(greeting()); const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);
  usePoll(async () => { const [i, t] = await Promise.all([listIntents(), getTrust()]); setIntents(i); setTrust(t); setAt(Date.now()); }, 2000);
  const items: ContextItem[] = [
    ...(trust ? [{ id: "limit_strip", label: "Limit", value: `Celia can act alone up to ${usd(trust.limit_cents)}`, source: "trust" as const, ref: { kind: "trust", id: "current" } }] : []),
    ...intents.map((i) => ({ id: `row_${i.intent_id}`, label: customerName(i), value: `${kindText(i)} · ${usd(i.total_cents)} · ${statusText(i.status)}`,
      source: "screen" as const, ref: { kind: "intent", id: i.intent_id } })),
  ];
  useScreenContext("inbox", items);
  return <InboxView intents={intents} trust={trust} hello={hello} updatedAgo={at === null ? null : Math.max(0, Math.round((now - at) / 1000))} />;
}
