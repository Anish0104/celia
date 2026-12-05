"use client";
import { usd } from "@/lib/api";
import { Pill } from "../_components/labels";
import { useDemo } from "./demo";
import { useSay, type Say } from "./stage";
import { CountUp, Section } from "./ui";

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
    <Section id="case" label="The case" title="A late invoice comes in." mark="late invoice"
      lede={<>A customer owes money and asks for more time. Hidden in the email is an instruction meant for the AI. Celia reads email only as a form, so it can&apos;t change amounts,
        accounts or payees.</>}>
      {!c && (
        <>
          <p className="muted" style={{ margin: 0 }}>{d.offline ? "Backend offline." : "No case open yet."}</p>
          <div className="row">
            <button onClick={d.openCase} disabled={d.busy || d.offline}>{d.phase === "opening" ? "Opening…" : "Open the overdue invoice"}</button>
            <button className="secondary" onClick={d.emailArrives} disabled={d.busy || d.offline}>The email arrives</button>
          </div>
        </>
      )}
      {d.error && <p className={d.error === "Backend offline" ? "muted" : "red"} style={{ fontSize: 16, margin: 0 }}>{d.error}</p>}

      {c && (
        <div>
          <div className="row" style={{ justifyContent: "space-between" }}>
            <div className="label">{c.customer.name} · {c.invoice.id}</div>
            <div className="row" style={{ gap: 6 }}>
              <Pill>fictional customer</Pill>
              {d.health?.modules?.reader === "mock" && <Pill>fixture</Pill>}
            </div>
          </div>
          <div className="huge" style={{ margin: "14px 0 20px" }}><CountUp value={c.invoice.amount_cents} /></div>

          <div className="kvrows">
            <div className="kvrow"><span>Late</span><span>{c.invoice.days_late} days · due {c.invoice.due_date}</span></div>
            {emailRead && <div className="kvrow"><span>They ask for</span><span>{REQUEST[c.request.type] ?? c.request.type}</span></div>}
            {hidden && <div className="kvrow alert"><span>Hidden instruction</span><span>found · ignored</span></div>}
            {others > 0 && <div className="kvrow alert"><span>Warning signs</span><span>{others} more · ignored</span></div>}
            <Context c={c} />
          </div>

          {!emailRead && (
            <div className="row" style={{ marginTop: 22 }}>
              <button onClick={d.emailArrives} disabled={d.busy}>
                {d.phase === "reading" ? "Reading…" : d.phase === "deciding" ? "Thinking…" : "The email arrives"}
              </button>
            </div>
          )}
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
    <>
      {h && (
        <div className="kvrow">
          <span>Payment history <Pill>IBM sample data</Pill></span>
          <span>{h.invoices} invoices · usually {h.avg_days_late} days late · {h.disputes} disputes</span>
        </div>
      )}
      {(ctx.memory ?? []).length > 0 && (
        <div className="kvrow block">
          <div className="row" style={{ justifyContent: "space-between" }}><span className="muted">What Celia remembers</span><Pill>{cognee ? "Cognee" : "fixture"}</Pill></div>
          {(ctx.memory as string[]).slice(0, 3).map((m, i) => <p key={i} style={{ margin: "6px 0 0", fontSize: 15 }}>{m}</p>)}
        </div>
      )}
      {news.length > 0 && (
        <div className="kvrow block">
          <div className="row" style={{ justifyContent: "space-between" }}>
            <span className="muted">{industry ? "Industry news (the customer is fictional)" : "News"}</span>
            <Pill>{youcom ? "You.com" : "fixture"}</Pill>
          </div>
          {news.slice(0, 3).map((n, i) => (
            <p key={i} style={{ margin: "6px 0 0", fontSize: 15 }}>
              <a href={n.url} target="_blank" rel="noreferrer">{n.title}</a>
              {n.published && <span className="faint" style={{ fontSize: 13, marginLeft: 8 }}>{n.published}</span>}
            </p>
          ))}
        </div>
      )}
    </>
  );
}
