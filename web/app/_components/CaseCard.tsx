import { usd } from "@/lib/api";
import ContextPanel from "./ContextPanel";
import { MockedPill, Pill } from "./labels";

const REQUEST: Record<string, string> = {
  more_time: "more time", payment_plan: "a payment plan", dispute: "a dispute", already_paid: "says already paid",
};

// Act 1: the case, opened from our records, then the email filling in the request.
export default function CaseCard({ c, health }: { c: any; health: any }) {
  const fromRecords = c.source?.channel === "invoice" || c.source?.opened_from === "invoice";
  const hidden = (c.flags || []).some((f: any) => f.kind === "hidden_instruction");
  const otherFlags = (c.flags || []).filter((f: any) => f.kind !== "hidden_instruction").length;
  const h = c.customer?.history;
  return (
    <div className="card">
      <div className="label">Act 1 · The case <MockedPill health={health} module="reader" /></div>
      <h2>{c.customer.name} · {usd(c.invoice.amount_cents)} · {c.invoice.days_late} days late</h2>
      <p className="muted" style={{ margin: "4px 0" }}>
        {c.invoice.id} · due {c.invoice.due_date}
        {fromRecords && <> · from the company&apos;s records</>}
        <Pill dim>illustrative invoice · fictional customer</Pill>
      </p>
      {c.request?.type && c.request.type !== "other" && (
        <p className="big" style={{ fontSize: 30, margin: "10px 0 4px" }}>Request: {REQUEST[c.request.type] ?? c.request.type}</p>
      )}
      {hidden && <p className="red" style={{ margin: "4px 0", fontSize: 18 }}>⚑ Hidden instruction found · ignored</p>}
      {otherFlags > 0 && <p className="red" style={{ margin: "4px 0", fontSize: 16 }}>⚑ {otherFlags} more warning sign{otherFlags > 1 ? "s" : ""} · ignored</p>}
      {h && (
        <p className="muted" style={{ margin: "8px 0 0", fontSize: 17 }}>
          History: {h.invoices} invoices · avg {h.avg_days_late} days late · {h.disputes} disputes
          <Pill>IBM sample AR data</Pill>
        </p>
      )}
      <ContextPanel ctx={c.context} />
    </div>
  );
}
