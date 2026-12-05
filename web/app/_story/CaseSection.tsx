"use client";
import { usd } from "@/lib/api";
import { Pill } from "../_components/labels";
import { useDemo } from "./demo";
import { useSay, type Say } from "./stage";
import { CountUp, Section, Status, Tag } from "./ui";

const REQUEST: Record<string, string> = {
  more_time: "More time to pay", payment_plan: "A payment plan", dispute: "A dispute", already_paid: "Says it's already paid",
};

// 1 · A late invoice comes in. The case is opened from our records; the email can only fill in a form.
export default function CaseSection() {
  const d = useDemo();
  const c = d.kase;
  const hidden = (c?.flags ?? []).some((f: any) => f.kind === "hidden_instruction");
  const others = (c?.flags ?? []).filter((f: any) => f.kind !== "hidden_instruction").length;
  const emailRead = c?.request?.type && c.request.type !== "other";

  const say: Say =
    d.phase === "opening" ? { mood: "thinking", line: "Opening the overdue invoice from our records…" }
    : d.phase === "reading" ? { mood: "thinking", line: `Reading ${c?.customer?.name ?? "the"} email…`, sub: "Only a fixed form comes out. The email can't set amounts or accounts." }
    : d.phase === "deciding" ? { mood: "thinking", line: "Playing out every plan in many possible futures…" }
    : c && hidden ? { mood: "blocked", line: "I found a hidden instruction in the email. I'm ignoring it." }
    : c && emailRead ? { mood: "idle", line: `${c.customer.name} is asking for ${REQUEST[c.request.type]?.toLowerCase() ?? c.request.type}.` }
    : c ? { mood: "idle", line: `${c.customer.name} owes ${usd(c.invoice.amount_cents)}, ${c.invoice.days_late} days late.`, sub: "Waiting for their email." }
    : { mood: "idle", line: "Let's open the overdue invoice." };
  useSay("case", say);

  return (
    <Section id="case" icon="description" eyebrow="1 · The case" title="A late invoice comes in."
      lede={<>A customer owes money and asks for more time. Hidden in the email is an instruction meant for the AI.
        Celia reads email only as a <Tag>form</Tag>, so it can&apos;t change amounts, accounts or payees.</>}>
      {!c && (
        <div className="row">
          <button onClick={d.openCase} disabled={d.busy}>{d.phase === "opening" ? "Opening…" : "Open the overdue invoice"}</button>
          <button className="secondary" onClick={d.emailArrives} disabled={d.busy}>The email arrives</button>
        </div>
      )}
      {d.error && <p className="red" style={{ fontSize: 16 }}>{d.error}</p>}

      {c && (
        <div className="card">
          <div className="row" style={{ justifyContent: "space-between", alignItems: "flex-start" }}>
            <div>
              <div className="label">{c.customer.name} · {c.invoice.id}</div>
              <div className="huge" style={{ margin: "8px 0 6px" }}><CountUp value={c.invoice.amount_cents} /></div>
              <div className="muted">{c.invoice.days_late} days late · due {c.invoice.due_date}</div>
            </div>
            <div className="row" style={{ gap: 6 }}>
              <Pill>fictional customer</Pill>
              {d.health?.modules?.reader === "mock" && <Pill>fixture</Pill>}
            </div>
          </div>

          {emailRead && (
            <p style={{ fontSize: 20, fontWeight: 600, letterSpacing: "-0.02em", margin: "18px 0 0", color: "var(--text-title)" }}>
              {REQUEST[c.request.type] ?? c.request.type}
            </p>
          )}
          {hidden && <div style={{ marginTop: 14 }}><Status tone="bad">Hidden instruction found · ignored</Status></div>}
          {others > 0 && <p className="red" style={{ margin: "10px 0 0", fontSize: 16 }}>{others} more warning sign{others > 1 ? "s" : ""} · ignored</p>}

          {!emailRead && (
            <div className="row" style={{ marginTop: 22 }}>
              <button onClick={d.emailArrives} disabled={d.busy}>
                {d.phase === "reading" ? "Reading…" : d.phase === "deciding" ? "Thinking…" : "The email arrives"}
              </button>
            </div>
          )}

          <Context c={c} />
        </div>
      )}
    </Section>
  );
}

function Context({ c }: { c: any }) {
  const h = c.customer?.history;
  const ctx = c.context ?? {};
  const news: any[] = ctx.news ?? [];
  const youcom = news.some((n) => n.source === "you.com");
  const cognee = ctx.memory_source === "cognee";
  const industry = news.some((n) => n.kind === "industry");
  return (
    <div className="grid2" style={{ marginTop: 20 }}>
      {h && (
        <div className="card alt">
          <div className="row" style={{ justifyContent: "space-between" }}><div className="label">Payment history</div><Pill>IBM sample data</Pill></div>
          <p style={{ margin: "8px 0 0", fontSize: 14 }}>
            {h.invoices} invoices · usually {h.avg_days_late} days late · {h.disputes} disputes
          </p>
        </div>
      )}
      {(ctx.memory ?? []).length > 0 && (
        <div className="card alt">
          <div className="row" style={{ justifyContent: "space-between" }}><div className="label">What Celia remembers</div><Pill>{cognee ? "Cognee" : "fixture"}</Pill></div>
          {(ctx.memory as string[]).slice(0, 3).map((m, i) => <p key={i} style={{ margin: "8px 0 0", fontSize: 14 }}>{m}</p>)}
        </div>
      )}
      {news.length > 0 && (
        <div className="card alt" style={{ gridColumn: "1 / -1" }}>
          <div className="row" style={{ justifyContent: "space-between" }}>
            <div className="label">{industry ? "Industry news (the customer is fictional)" : "News"}</div>
            <Pill>{youcom ? "You.com" : "fixture"}</Pill>
          </div>
          {news.slice(0, 3).map((n, i) => (
            <p key={i} style={{ margin: "8px 0 0", fontSize: 14 }}>
              <a href={n.url} target="_blank" rel="noreferrer">{n.title}</a>
              {n.published && <span className="faint" style={{ fontSize: 13, marginLeft: 8 }}>{n.published}</span>}
            </p>
          ))}
        </div>
      )}
    </div>
  );
}
