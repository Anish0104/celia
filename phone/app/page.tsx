"use client";
import { useState } from "react";
import Celia from "@/app/_components/Celia";
import { getTrust, listIntents } from "./_lib/client";
import { usd } from "./_lib/format";
import { customerName, kindOf } from "./_lib/approval";
import type { ContextItem, Intent, Trust } from "./_lib/types";
import { usePoll, useScreenContext } from "./_ui/AppShell";
import { InboxView, needsYou, statusText } from "./_views/views";

// /: everything open, newest first. Polls every 2 s.
export default function Inbox() {
  const [intents, setIntents] = useState<Intent[]>([]);
  const [trust, setTrust] = useState<Trust | null>(null);
  usePoll(async () => { const [i, t] = await Promise.all([listIntents(), getTrust()]); setIntents(i); setTrust(t); }, 2000);
  const items: ContextItem[] = [
    ...(trust ? [{ id: "limit_strip", label: "Limit", value: `Celia can act alone up to ${usd(trust.limit_cents)}`, source: "trust" as const, ref: { kind: "trust", id: "current" } }] : []),
    ...intents.map((i) => ({ id: `row_${i.intent_id}`, label: customerName(i), value: `${kindOf(i)} · ${usd(i.total_cents)} · ${statusText(i.status)}`,
      source: "screen" as const, ref: { kind: "intent", id: i.intent_id } })),
  ];
  useScreenContext("inbox", items);
  const waiting = intents.some(needsYou);
  return <><div className="celia-hero"><Celia mood={waiting ? "asking" : "idle"} size="small" /></div><InboxView intents={intents} trust={trust} />
    <nav className="qchips" style={{ marginTop: 24 }}><a href="/trust">Trust</a> · <a href="/brief">Morning brief</a> · <a href="/customer/C-0042">Acme Corp</a> · <a href="/call">Call</a> · <a href="/register">CFO passkey</a></nav></>;
}
