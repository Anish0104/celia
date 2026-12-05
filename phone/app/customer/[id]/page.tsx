"use client";
import { use, useEffect, useState } from "react";
import { getCase, getPromises, listIntents } from "../../_lib/client";
import { pct, usd } from "../../_lib/format";
import type { ContextItem, Promises } from "../../_lib/types";
import { useScreenContext } from "../../_ui/AppShell";
import { CustomerView } from "../../_views/views";

export default function CustomerPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const [p, setP] = useState<Promises | null | undefined>(undefined);
  const [cust, setCust] = useState<any>(null);
  useEffect(() => {
    getPromises(id).then(setP).catch(() => setP(null));
    // the customer record (name, history) comes with a case: use this customer's latest request
    (async () => {
      const mine = (await listIntents().catch(() => [])).find((i) => i.customer_id === id);
      const c = await getCase(mine?.case_id || "case_4471").catch(() => null);
      if (c?.customer?.id === id) setCust(c.customer);
    })();
  }, [id]);
  const ref = { kind: "promises", id };
  const items: ContextItem[] = p ? [
    { id: "promise_score", label: "Promise score", value: pct(p.score), source: "promises", ref, untrusted: true },
    ...(cust?.history ? [{ id: "days_late", label: "Avg days late", value: String(cust.history.avg_days_late), source: "screen" as const, ref: { kind: "case", id: "case_4471" } }] : []),
    ...p.promises.map((x) => ({ id: `promise_${x.status}`, label: `Promise (${x.status})`, value: `${usd(x.amount_cents)} by ${x.due_date}`,
      source: "promises" as const, ref, untrusted: true })),
  ] : [];
  useScreenContext("customer", items);
  if (p === undefined) return <div className="scr"><p className="muted">Loading…</p></div>;
  if (p === null) return <div className="scr"><h1 className="title">No promise history</h1><p className="muted mt8">Nothing recorded for {id}.</p></div>;
  const h = cust?.history;
  const meta = [id, cust?.years_as_customer != null && `${cust.years_as_customer} years`, h && `${h.invoices} invoices`, h && `${h.disputes} disputes`].filter(Boolean).join(" · ");
  return <CustomerView promises={p} meta={meta} lateDays={typeof h?.avg_days_late === "number" ? h.avg_days_late : null} />;
}
