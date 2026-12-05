"use client";
import { use, useEffect, useState } from "react";
import { getPromises } from "../../_lib/client";
import { pct, usd } from "../../_lib/format";
import type { ContextItem, Promises } from "../../_lib/types";
import { useScreenContext } from "../../_ui/AppShell";
import { CustomerView } from "../../_views/views";

export default function CustomerPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const [p, setP] = useState<Promises | null | undefined>(undefined);
  useEffect(() => { getPromises(id).then(setP).catch(() => setP(null)); }, [id]);
  const ref = { kind: "promises", id };
  const items: ContextItem[] = p ? [
    { id: "promise_score", label: "Promise score", value: pct(p.score), source: "promises", ref, untrusted: true },
    ...p.promises.map((x) => ({ id: `promise_${x.status}`, label: `Promise (${x.status})`, value: `${usd(x.amount_cents)} by ${x.due_date}`,
      source: "promises" as const, ref, untrusted: true })),
  ] : [];
  useScreenContext("customer", items);
  if (p === undefined) return <p className="muted">Loading…</p>;
  if (p === null) return <p>No promise history for this customer.</p>;
  return <CustomerView promises={p} />;
}
