// Screen views: data in, markup out. No fetching, no Next imports, so tests render them directly.
// Every element the assistant may point at carries data-ctx="<item id>".
import type { ApprovalModel } from "../_lib/approval";
import { customerName, kindOf } from "../_lib/approval";
import { maskAccounts, pct, shortHash, usd } from "../_lib/format";
import type { SignResult } from "../_lib/passkeys";
import type { Brief, Intent, Promises, Trust, Verify, VerifyStep } from "../_lib/types";

const STATUS_TEXT: Record<string, string> = {
  pending: "Needs you", needs_approval: "Needs you", auto_approved: "Auto-approved by Celia",
  signed: "Signed", paid: "Signed", declined: "Declined", invalid: "Rejected",
};
const KIND_TEXT: Record<string, string> = { write_off: "Write-off", payment_plan: "Payment plan", discount: "Discount" };

export const statusText = (s: string) => STATUS_TEXT[s] || s;
export const needsYou = (i: Intent) => i.status === "pending" || i.status === "needs_approval";

// ---------- inbox

export function InboxView({ intents, trust }: { intents: Intent[]; trust: Trust | null }) {
  const sorted = [...intents].sort((a, b) => Number(needsYou(b)) - Number(needsYou(a)));
  return (
    <div className="screen">
      <div className="strip" data-ctx="limit_strip">
        {trust ? <>Celia can act alone up to <b>{usd(trust.limit_cents)}</b></> : "Loading limit…"}
      </div>
      <h1>Inbox</h1>
      {sorted.filter(needsYou).length === 0 && <p className="empty">Nothing needs you. Celia&apos;s handling it.</p>}
      <ul className="list">
        {sorted.map((i) => (
          <li key={i.intent_id} data-ctx={`row_${i.intent_id}`}>
            <a href={`/approve/${i.intent_id}`} className="row">
              <span className="row-main"><b>{customerName(i)}</b><span className="muted">{KIND_TEXT[kindOf(i)]}</span></span>
              <span className="row-side"><b>{usd(i.total_cents)}</b>
                <span className={`tag ${needsYou(i) ? "tag-you" : ""}`}>{statusText(i.status)}</span></span>
            </a>
          </li>
        ))}
      </ul>
    </div>
  );
}

// ---------- approval card

export function ApprovalView({ intent, model, busy, result, onApprove, onDecline, onAsk, readOnly }: {
  intent: Intent; model: ApprovalModel; busy?: boolean; result?: SignResult | null; readOnly?: boolean;
  onApprove?: () => void; onDecline?: () => void; onAsk?: () => void;
}) {
  const open = intent.status === "pending" || intent.status === "needs_approval";
  return (
    <div className="screen approval">
      <section className="ask" data-ctx="ask">
        <div className="big" data-ctx="amount">{model.amountText}</div>
        <p className="sentence">{model.sentence}</p>
      </section>
      <section data-ctx="why"><h2>Why it&apos;s here</h2><p>{model.why}</p>
        {model.limitText && <p className="muted" data-ctx="limit">{model.limitText}</p>}</section>
      {model.chips.length > 0 && <section><h2>Evidence</h2>
        <ul className="chips">{model.chips.map((c) => (
          <li key={c.id} className={`chip chip-${c.tone}`} data-ctx={c.id}>
            <b>{c.title}</b>
            {(c.claimed || c.evidence) && <span className="vs">
              {c.claimed && <span><span className="k">claimed</span> {c.claimed}</span>}
              {c.evidence && <span><span className="k">evidence</span> {c.evidence}</span>}</span>}
          </li>))}</ul></section>}
      {(model.recommendation || model.keyQuestion) && <section><h2>Celia recommends</h2>
        {model.recommendation && <p data-ctx="recommend">{model.recommendation}</p>}
        {model.keyQuestion && <p className="kq" data-ctx="key_question">Key question: {model.keyQuestion}</p>}</section>}
      {result ? <SignResultView result={result} /> : !readOnly && open && (
        <div className="buttons">
          <button className="primary" data-ctx="btn_approve" onClick={onApprove} disabled={busy}>
            {busy ? "Waiting for Face ID…" : "Approve with Face ID"}</button>
          <button data-ctx="btn_decline" onClick={onDecline} disabled={busy}>Decline (signed)</button>
          <button className="ghost" onClick={onAsk}>Ask Celia</button>
        </div>)}
      {!open && !result && <p className="tag">{statusText(intent.status)}</p>}
      <p className="fine">Intent {intent.intent_id} · hash {shortHash(intent.hash, 12)}
        {intent.created_at ? ` · ${new Date(intent.created_at).toLocaleString()}` : ""}</p>
    </div>
  );
}

export function SignResultView({ result }: { result: SignResult }) {
  if (result.kind === "signed")
    return <div className="result ok" data-ctx="result">
      <b>{result.decision === "approve" ? "Signed" : "Declined · signed"}</b> · hash {shortHash(result.hash, 12)} · logged
      {result.note && <p className="muted">{result.note}</p>}</div>;
  if (result.kind === "tampered")
    return <div className="result bad" data-ctx="result">
      <b>Rejected — this isn&apos;t what you signed</b>
      <div className="side">
        <div><span className="k">you saw</span><b>{usd(result.displayed.total_cents)}</b></div>
        <div><span className="k">it is now</span><b>{usd(result.current.total_cents)}</b></div>
      </div>
      <p className="muted">Nothing was signed. Nothing moves.</p></div>;
  return <div className="result bad"><b>Couldn&apos;t sign.</b> {result.message}</div>;
}

// ---------- trust

export function TrustView({ trust, onPromote, busy, msg }: { trust: Trust; onPromote?: () => void; busy?: boolean; msg?: string }) {
  const p = trust.pending_promotion;
  return (
    <div className="screen">
      <section data-ctx="limit"><div className="big">{usd(trust.limit_cents)}</div>
        <p>Celia can act alone up to this. Above it, she asks you.</p></section>
      {p && <section className="promo" data-ctx="promotion">
        <p className="sentence">Raise Celia&apos;s limit to {usd(p.proposed_ceiling_cents)}?</p>
        <p className="muted">Ceiling now {usd(p.current_ceiling_cents ?? trust.ceiling_cents ?? 0)}.</p>
        <button className="primary" onClick={onPromote} disabled={busy}>{busy ? "Waiting for Face ID…" : "Approve with Face ID"}</button>
      </section>}
      {msg && <p className="muted">{msg}</p>}
      <section data-ctx="history"><h2>History</h2>
        <ul className="list plain">{(trust.history || []).map((h, n) => (
          <li key={n}><span>{h.t}</span> <b>{h.event === "big_miss" ? "halved" : h.event === "promotion" ? "grew" : h.event}</b> <span>{usd(h.limit_cents)}</span></li>))}
        </ul></section>
      {trust.calibration && <p className="fine" data-ctx="calibration">
        Calibration ({trust.calibration.label}): Brier {trust.calibration.brier.toFixed(3)}, coverage {pct(trust.calibration.coverage)}.</p>}
    </div>
  );
}

// ---------- customer promises

export function CustomerView({ promises }: { promises: Promises }) {
  return (
    <div className="screen">
      <h1>{promises.customer}</h1>
      <section data-ctx="promise_score"><div className="big">{pct(promises.score)}</div>
        <p>Promises kept: {promises.kept} of {promises.kept + promises.broken}.</p></section>
      <ul className="list plain">{promises.promises.map((p) => (
        <li key={p.id} data-ctx={`promise_${p.status}`}>
          <b>{usd(p.amount_cents)}</b> by {p.due_date} · <span className={`tag ${p.status === "broken" ? "tag-you" : ""}`}>{p.status}</span>
          {p.status === "open" && <> · {pct(p.p_keep)} chance</>}
          {p.note && <div className="muted">{maskAccounts(p.note)}</div>}
        </li>))}</ul>
      <p className="fine">Illustrative history: the promises endpoint is not built yet.</p>
    </div>
  );
}

// ---------- morning brief

export function BriefView({ brief }: { brief: Brief & { illustrative?: boolean } }) {
  return (
    <div className="screen">
      <h1>Good morning</h1>
      <section data-ctx="summary"><p className="sentence">Overnight Celia worked through {brief.n_invoices} invoices.</p>
        <p>{brief.auto_approved} handled alone · {brief.sent_to_you} sent to you · {brief.scams_blocked} scams blocked.</p>
        <p className="muted">Limit {usd(brief.limit_start_cents)} → {usd(brief.limit_end_cents)}</p></section>
      <h2>Top approvals</h2>
      <ul className="list">{brief.top.slice(0, 3).map((t, n) => (
        <li key={t.intent_id} data-ctx={`top_${n + 1}`}><a className="row" href={`/approve/${t.intent_id}`}>
          <span className="row-main"><b>{t.customer}</b><span className="muted">{t.why}</span></span>
          <span className="row-side"><b>{usd(t.amount_cents)}</b></span></a></li>))}</ul>
      <p className="fine">{brief.label}{brief.illustrative ? " · illustrative (night shift not built yet)" : ""}</p>
    </div>
  );
}

// ---------- verify: why this money moved

const CHECKS: [keyof Verify["checks"], string, string][] = [
  ["terms_match", "Terms match", "What was signed is what the decision chose and what got paid."],
  ["chain_ok", "Chain intact", "Every ledger event links to the one before it."],
  ["checkpoint_sig_ok", "Signature valid", "The ledger checkpoint's signature checks out."],
];
const STEP_TITLE: Record<VerifyStep["step"], string> = {
  payment: "Payment", signed_approval: "Approval", intent: "Intent", decision: "Decision", news: "News", email: "Email",
};
const newsText = (n: unknown) => typeof n === "string" ? n : (n as any)?.headline || (n as any)?.title || "News event";

function stepBody(s: VerifyStep) {
  switch (s.step) {
    case "payment": return <>{usd(Number(s.amount_cents || 0))} · {s.status}{s.installment ? ` · installment ${s.installment}` : ""}{s.provider ? ` · ${s.provider}` : ""}</>;
    case "signed_approval": return <>Signed with Face ID{s.signed_by ? ` by ${s.signed_by}` : ""} · hash {shortHash(s.hash, 12)}</>;
    case "intent": return <>{usd(Number(s.total_cents || 0))} · {s.intent_id} · hash {shortHash(s.hash, 12)}</>;
    case "decision": return <>{s.abstain ? "Celia abstained and asked you" : `Chose: ${maskAccounts(s.chosen_idea?.label || s.winner_id || "")}`}
      {s.n_futures ? ` · ${s.n_futures.toLocaleString()} futures per idea` : ""}
      {s.key_question && <span className="muted"> · Key question: {maskAccounts(s.key_question)}</span>}</>;
    case "news": return <>{(s.reruns || []).length === 0 ? "No news reruns"
      : (s.reruns as any[]).map((r, n) => <span key={n} className="block">{maskAccounts(newsText(r.news))} · {r.changed ? "changed the pick" : "pick held"}</span>)}</>;
    case "email": return <>{s.channel || "email"} · {s.invoice_id}{s.request_type ? ` · ${String(s.request_type).replace(/_/g, " ")}` : ""}
      {(s.flags || []).filter((f: any, n: number, all: any[]) => all.findIndex((g) => g.kind === f.kind && g.excerpt === f.excerpt) === n).map((f: any, n: number) => <span key={n} className="block flag">⚑ {String(f.kind).replace(/_/g, " ")}: “{maskAccounts(f.excerpt)}” · read as data</span>)}</>;
  }
}

export function VerifyView({ v }: { v: Verify }) {
  const order: VerifyStep["step"][] = ["payment", "signed_approval", "intent", "decision", "news", "email"];
  const steps = [...v.steps].sort((a, b) => order.indexOf(a.step) - order.indexOf(b.step));
  // Nothing signed yet: there are no signed terms to compare, so "terms match" is waiting, not failed.
  const unsigned = !steps.some((s) => s.step === "signed_approval");
  const state = (k: keyof Verify["checks"]) => unsigned && k === "terms_match" ? "wait" : v.checks[k]?.ok ? "ok" : "bad";
  const failed = CHECKS.some(([k]) => state(k) === "bad");
  return (
    <div className="screen verify">
      <h1>{failed ? "Not verified" : unsigned ? "Not signed yet" : "Verified"}</h1>
      <p className="muted">Why this money moved: {v.id}</p>
      <ul className="checks">{CHECKS.map(([k, title, sub]) => {
        const st = state(k);
        return <li key={k} className={`check ${st}`} data-ctx={`check_${k}`}>
          <span className="mark" aria-hidden>{st === "ok" ? "✓" : st === "wait" ? "…" : "✕"}</span>
          <span><b>{title}</b><span className="muted block">{st === "ok" ? sub
            : st === "wait" ? "Waiting for your signature. Nothing moves until you sign." : "Failed. Nothing should move on this."}</span></span></li>;
      })}</ul>
      <h2>Walking back</h2>
      <ol className="steps">{steps.map((s, n) => (
        <li key={n} data-ctx={`step_${s.step}`}>
          <b>{STEP_TITLE[s.step] || s.step}</b>
          <div>{stepBody(s)}</div>
          {s.event && <div className="fine">#{s.event.seq} · {new Date(s.event.ts).toLocaleString()} · {shortHash(s.event.hash, 10)}</div>}
        </li>))}</ol>
      {v.mock && <p className="fine">Mock receipt · illustrative</p>}
    </div>
  );
}
