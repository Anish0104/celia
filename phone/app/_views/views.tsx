// Screens: data in, markup out. No fetching and no Next imports, so tests render them directly.
// They only compose the shared components in _ui. Every item the assistant may point at carries data-ctx.
import type { ReactNode } from "react";
import type { ApprovalModel } from "../_lib/approval";
import { customerName, kindOf } from "../_lib/approval";
import { maskAccounts, pct, shortHash, usd } from "../_lib/format";
import type { SignResult } from "../_lib/passkeys";
import type { Brief, Intent, Promises, Trust, Verify, VerifyStep } from "../_lib/types";
import Button, { LinkButton } from "../_ui/Button";
import Capsule from "../_ui/Capsule";
import Celia, { type Mood } from "../_ui/Celia";
import EvidenceChip from "../_ui/EvidenceChip";
import HeroCard from "../_ui/HeroCard";
import { Back, Check, Lock } from "../_ui/Icons";
import Pill, { type PillTone } from "../_ui/Pill";
import Row from "../_ui/Row";
import SectionHeader from "../_ui/SectionHeader";
import Ticker, { type TickerItem } from "../_ui/Ticker";

type Slot = (anchor: string) => ReactNode;
const none: Slot = () => null;
const h8 = (h?: string | null) => (h || "").slice(0, 8);

const STATUS: Record<string, [string, PillTone]> = {
  pending: ["Needs you", "need"], needs_approval: ["Needs you", "need"], auto_approved: ["Auto-approved by Celia", undefined],
  signed: ["Signed", "ok"], paid: ["Signed", "ok"], declined: ["Declined", "bad"], invalid: ["Rejected", "bad"],
};
const KIND_TEXT: Record<string, string> = { write_off: "Write-off", payment_plan: "Payment plan", discount: "Discount" };

export const statusText = (s: string) => STATUS[s]?.[0] || s;
export const needsYou = (i: Intent) => i.status === "pending" || i.status === "needs_approval";
export const kindText = (i: Intent) => KIND_TEXT[kindOf(i)] || "Request";

function StatusPill({ status }: { status: string }) {
  const [text, tone] = STATUS[status] || [status, undefined];
  return <Pill tone={tone}>{text}</Pill>;
}

// ---------- inbox

export function inboxTicker(intents: Intent[], trust: Trust | null): { items: TickerItem[]; sentence: string } {
  const open = intents.filter(needsYou);
  const count = (s: string) => intents.filter((i) => i.status === s).length;
  const last = trust?.history?.[trust.history.length - 1];
  const items: TickerItem[] = [];
  if (trust) items.push({ text: `LIMIT ${usd(trust.limit_cents)}${last?.event === "promotion" ? " ▲" : last?.event === "big_miss" ? " ▼" : ""}`,
    dir: last?.event === "promotion" ? "up" : last?.event === "big_miss" ? "dn" : undefined });
  items.push({ text: `OPEN ${open.length} · ${usd(open.reduce((a, i) => a + i.total_cents, 0))}` });
  items.push({ text: `AUTO ${count("auto_approved")}`, dir: count("auto_approved") ? "up" : undefined });
  items.push({ text: `SIGNED ${count("signed") + count("paid")}`, dir: count("signed") + count("paid") ? "up" : undefined });
  items.push({ text: `DECLINED ${count("declined")}`, dir: count("declined") ? "dn" : undefined });
  for (const i of intents) items.push({ text: `${customerName(i).toUpperCase()} ${usd(i.total_cents)} ${statusText(i.status).toUpperCase()}`,
    dir: needsYou(i) ? undefined : i.status === "declined" || i.status === "invalid" ? "dn" : "up" });
  const sentence = `${trust ? `Celia can act alone up to ${usd(trust.limit_cents)}. ` : ""}${open.length} open, ${count("auto_approved")} auto-approved, `
    + `${count("signed") + count("paid")} signed, ${count("declined")} declined.`;
  return { items, sentence };
}

export function greeting(d = new Date()) {
  const h = d.getHours();
  return h < 12 ? "Morning, CFO." : h < 18 ? "Afternoon, CFO." : "Evening, CFO.";
}

export function InboxView({ intents, trust, updatedAgo, hello = "Morning, CFO." }: {
  intents: Intent[]; trust: Trust | null; updatedAgo?: number | null; hello?: string;
}) {
  const sorted = [...intents].sort((a, b) => Number(needsYou(b)) - Number(needsYou(a)));
  const n = sorted.filter(needsYou).length;
  const next = trust ? (trust.pending_promotion?.proposed_ceiling_cents ?? trust.ceiling_cents ?? null) : null;
  const t = inboxTicker(intents, trust);
  return (
    <div className="scr">
      <div className="hstack">
        <Celia mood={n ? "ask" : "idle"} size={48} />
        <div><h1 className="title">{hello}</h1>
          <p className="sub">{n === 0 ? "All handled. Nothing needs your signature." : `${n === 1 ? "One needs" : `${n} need`} your signature. The rest is handled.`}</p></div>
      </div>
      <Ticker items={t.items} sentence={t.sentence} />
      <HeroCard className="mt16" data-ctx="limit_strip">
        <p className="eyebrow">Celia can act alone up to</p>
        <div className="huge mt8" style={{ fontSize: 32 }}>{trust ? usd(trust.limit_cents) : "—"}</div>
        {trust && next && next > 0 && <>
          <div className="bar mt12" role="img" aria-label={`${pct(Math.min(1, trust.limit_cents / next))} of the way to the next tier`}>
            <i style={{ width: `${Math.min(100, (trust.limit_cents / next) * 100)}%` }} /></div>
          <div className="between mt8 mono soft" style={{ fontSize: 10, letterSpacing: ".08em" }}><span>$0</span><span>NEXT TIER {usd(next)}</span></div>
        </>}
      </HeroCard>
      <div className="mt24"><SectionHeader title="Open" meta={updatedAgo == null ? "UPDATING" : `UPDATED ${updatedAgo}S AGO`} /></div>
      {n === 0 && <p className="empty">Nothing needs you. Celia&apos;s handling it.</p>}
      <div>{sorted.map((i) => (
        <a key={i.intent_id} className="irow" href={`/approve/${i.intent_id}`} data-ctx={`row_${i.intent_id}`}>
          <b>{customerName(i)}</b><span className="amt">{usd(i.total_cents)}</span>
          <span className="typ">{kindText(i)}</span><span className="st"><StatusPill status={i.status} /></span>
        </a>))}</div>
      <nav className="chips mt24" aria-label="More">
        <a className="chip" href="/trust" style={{ display: "inline-flex", alignItems: "center", textDecoration: "none" }}>Trust</a>
        <a className="chip" href="/brief" style={{ display: "inline-flex", alignItems: "center", textDecoration: "none" }}>Morning brief</a>
        <a className="chip" href="/customer/C-0042" style={{ display: "inline-flex", alignItems: "center", textDecoration: "none" }}>Acme Corp</a>
        <a className="chip" href="/call" style={{ display: "inline-flex", alignItems: "center", textDecoration: "none" }}>Call</a>
      </nav>
    </div>
  );
}

// ---------- live alert (full-screen overlay)

export function alertReason(i: Intent): string {
  if (i.policy?.reason) return i.policy.reason.toUpperCase();
  return kindOf(i) === "write_off" ? "WRITE-OFFS ALWAYS NEED YOU" : "ABOVE CELIA'S LIMIT · YOUR SIGNATURE NEEDED";
}

export function AlertView({ intent, onReview, onLater }: { intent: Intent; onReview: () => void; onLater: () => void }) {
  return (
    <div className="alert" role="alertdialog" aria-modal="true" aria-label={`Celia needs you: ${customerName(intent)}, ${kindText(intent)}, ${usd(intent.total_cents)}`}>
      <div className="in">
        <Capsule label="Celia needs you" light needs expanded={false} />
        <div className="mt32"><Celia mood="ask" size={84} /></div>
        <p className="eyebrow mt24">Celia needs you · now</p>
        <p className="huge mt12" style={{ fontSize: 34, letterSpacing: "-0.02em" }}>{customerName(intent)}</p>
        <p className="soft mt8">{kindText(intent)}</p>
        <div style={{ position: "relative" }}>
          <div className="iri-glow" style={{ width: 300, height: 200, left: "50%", top: "50%", transform: "translate(-50%,-50%)" }} />
          <p className="huge mt16" style={{ fontSize: 92, position: "relative" }}>{usd(intent.total_cents)}</p>
        </div>
        <p className="mono soft mt16" style={{ fontSize: 11, letterSpacing: ".08em" }}>{alertReason(intent)}</p>
        <div className="pin-bottom">
          <Button variant="lime" onClick={onReview}>Review</Button>
          <Button variant="text" onClick={onLater}>Later</Button>
        </div>
      </div>
    </div>
  );
}

// ---------- approval card

export type NoteKind = null | "note" | "refused";
/** Celia's mood and line on the approval card, from the state table (design §5). */
export function approvalFace(o: { open: boolean; model: ApprovalModel; result?: SignResult | null; busy?: boolean;
  reading?: boolean; note?: NoteKind; status?: string }): { mood: Mood; quip: string } {
  const base = o.model.mismatches > 0 ? "The numbers don't add up." : "This one needs your signature.";
  if (o.result?.kind === "tampered") return { mood: "block", quip: "Terms changed after signing. Blocked." };
  if (o.result?.kind === "signed") return { mood: "boss", quip: "Done. Signed and logged." };
  if (o.busy) return { mood: "think", quip: "Waiting for your Face ID." };
  if (o.reading) return { mood: "think", quip: o.open ? base : statusText(o.status || "") };
  if (o.note === "refused") return { mood: "idle", quip: "That one's yours to sign." };
  if (o.note === "note") return { mood: "idle", quip: o.model.leansDecline ? "I'd decline. Evidence below." : "Here's my read. Evidence below." };
  if (!o.open) return { mood: o.status === "signed" || o.status === "paid" ? "boss" : "idle", quip: statusText(o.status || "") };
  return { mood: "ask", quip: base };
}

const utc = (iso?: string | null) => {
  if (!iso) return "";
  const d = new Date(iso);
  return isNaN(d.getTime()) ? "" : `${d.toISOString().slice(0, 16).replace("T", " ")} UTC`;
};

export function ApprovalView({ intent, model, face, busy, result, onApprove, onDecline, onAsk, onTamper, readOnly, slot = none,
  callRef, at, receipt }: {
  intent: Intent; model: ApprovalModel; face: { mood: Mood; quip: string }; busy?: boolean; result?: SignResult | null; readOnly?: boolean;
  onApprove?: () => void; onDecline?: () => void; onAsk?: () => void; onTamper?: () => void; slot?: Slot;
  callRef?: string | null; at?: string | null; receipt?: boolean;
}) {
  const open = needsYou(intent);
  return (
    <div className="scr">
      <div className="bar-top">
        {!readOnly && <a className="back" href="/" aria-label="Back to inbox"><Back /></a>}
        <span className="title" style={{ fontSize: 17 }}>Approval</span>
        <span className="mono">{intent.invoice_id}</span>
      </div>

      <HeroCard className="mt12" data-ctx="ask">
        <div className="hstack" style={{ alignItems: "flex-start" }}>
          <Celia mood={face.mood} size={58} />
          <div><p className={`eyebrow ${open && !result ? "lime" : ""}`}>{result?.kind === "tampered" ? "Blocked"
            : result?.kind === "signed" ? (result.decision === "approve" ? "Signed" : "Declined") : open ? "Celia needs you" : statusText(intent.status)}</p>
            <p className="quip mt8" aria-live="polite">{face.quip}</p></div>
        </div>
        <div className="huge mt24" style={{ fontSize: 68 }} data-ctx="amount">{model.amountText}</div>
        <p className="mt12" style={{ fontSize: 20, fontWeight: 500, lineHeight: 1.3 }}>{model.sentence}</p>
      </HeroCard>
      {slot("ask")}{slot("amount")}

      <div className="surface mt16" data-ctx="why">
        <div className="hstack" style={{ gap: 10, alignItems: "flex-start" }}>
          <span style={{ marginTop: 2 }}><Lock /></span>
          <div><p style={{ fontWeight: 600 }}>{model.why}</p>
            {model.policyName && <p className="muted" style={{ fontSize: 14 }}>{model.policyName}</p>}
            {model.limitText && <p className="muted" style={{ fontSize: 14 }} data-ctx="limit">{model.limitText}</p>}</div>
        </div>
      </div>
      {slot("why")}{slot("limit")}

      {model.chips.length > 0 && <section className="mt24">
        <SectionHeader title="Evidence" meta={callRef ? `${callRef.toUpperCase()} × ${intent.invoice_id}` : intent.invoice_id} />
        {model.chips.map((c) => <div key={c.id}><EvidenceChip chip={c} />{slot(c.id)}</div>)}
      </section>}

      {(model.recommendation || model.keyQuestion) && <section className="mt24">
        <SectionHeader title="Celia recommends" meta={intent.decision_id ? intent.decision_id.toUpperCase() : undefined} />
        {model.recommendation && <p className="mt8" style={{ fontSize: 18, fontWeight: 500, lineHeight: 1.4 }} data-ctx="recommend">{model.recommendation}</p>}
        {slot("recommend")}
        {model.keyQuestion && <div className="kq" data-ctx="key_question">
          <p className="label">Key question</p><p className="mt8">{model.keyQuestion}</p>
          {(model.ifYes || model.ifNo) && <p className="muted mt8" style={{ fontSize: 14 }}>
            {model.ifYes && <>Yes → {model.ifYes}</>}{model.ifYes && model.ifNo && " · "}{model.ifNo && <>No → {model.ifNo}</>}</p>}
        </div>}
        {slot("key_question")}
      </section>}

      {result ? <SignResultView result={result} intentId={intent.intent_id} onTamper={onTamper} receipt={receipt} />
        : !readOnly && open && (
        <div className="stack mt24">
          <Button faceId data-ctx="btn_approve" onClick={onApprove} disabled={busy}>{busy ? "Waiting for your Face ID…" : "Approve with Face ID"}</Button>
          {slot("btn_approve")}
          <Button variant="out" data-ctx="btn_decline" onClick={onDecline} disabled={busy}>Decline · also signed</Button>
          {slot("btn_decline")}
          <Button variant="text" onClick={onAsk}><span className="cdot" aria-hidden="true" />Ask Celia</Button>
        </div>)}
      {!open && !result && <div className="mt24"><StatusPill status={intent.status} />
        {receipt && (intent.status === "signed" || intent.status === "paid") && <LinkButton variant="out" className="mt16" href={`/verify/${intent.intent_id}`}>Why did this money move?</LinkButton>}</div>}
      <p className="fine mt24">Intent {h8(intent.hash)}{at ? ` · ${utc(at)}` : ""} · the terms you see are what you sign</p>
    </div>
  );
}

export function SignResultView({ result, intentId, onTamper, receipt }: { result: SignResult; intentId?: string; onTamper?: () => void; receipt?: boolean }) {
  if (result.kind === "signed") return (
    <div className="result ok" data-ctx="result">
      <div className="head"><Check />{result.decision === "approve" ? "Approved" : "Declined"} · signed with Face ID</div>
      <p className="fine mt8" style={{ textTransform: "none" }}>hash {h8(result.hash)}… · logged</p>
      {result.note && <p className="muted mt8" style={{ fontSize: 14 }}>{result.note}</p>}
      {receipt && result.decision === "approve" && intentId && <LinkButton variant="out" className="mt12" href={`/verify/${intentId}`}>Why did this money move?</LinkButton>}
      {onTamper && result.decision === "approve" && <Button variant="danger" className="mt12" onClick={onTamper}>Presenter: tamper with the amount</Button>}
    </div>
  );
  if (result.kind === "tampered") return (
    <div className="result bad" data-ctx="result">
      <div className="head">Rejected — this isn&apos;t what you signed</div>
      <div className="tiles mt12">
        <div className="tile"><div className="label">You saw</div><div className="huge" style={{ fontSize: 26 }}>{usd(result.displayed.total_cents)}</div></div>
        <div className="tile bad"><div className="label red">Now on server</div><div className="huge" style={{ fontSize: 26 }}>{usd(result.current.total_cents)}</div></div>
      </div>
      <p className="fine mt12" style={{ textTransform: "none" }}>
        signed {h8(result.signedHash || result.displayed.hash)}… ≠ current {h8(result.currentHash || result.current.hash)}… · nothing moves</p>
    </div>
  );
  return <div className="result bad"><div className="head">Couldn&apos;t sign</div><p className="mt8">{result.message}</p></div>;
}

// ---------- register

export function RegisterView({ credential, busy, err, warn, device, https, secure, onCreate }: {
  credential: string | null; busy?: boolean; err?: string; warn?: string | null; device: string; https: boolean; secure?: boolean; onCreate: () => void;
}) {
  return (
    <div className="full">
      <div className="haze" aria-hidden="true" />
      <Celia mood={credential ? "boss" : busy ? "think" : "idle"} size={88} />
      <p className="eyebrow mt24">Step 1 of 1 · passkey</p>
      <h1 className="mt8" style={{ fontSize: 46, fontWeight: 300, letterSpacing: "-0.03em", lineHeight: 1.05, margin: "8px 0 0" }}>Become the CFO of Your Company Inc</h1>
      <p className="sub mt16">You hold the pen. I run the numbers — and I never hold a key.</p>
      <div className="mt24">
        <Row label="Device" value={device} />
        <Row label="Connection" value={https ? <span className="green">HTTPS ✓</span> : secure ? <span className="green">Localhost ✓</span> : <span className="red">Not secure · passkeys need HTTPS</span>} />
        <Row label="Alerts" value="Vibrate and sound" />
      </div>
      <div className="pin-bottom">
        {credential ? (
          <div className="stack">
            <div className="okbox"><b>You&apos;re the CFO.</b>
              <p className="fine mt8">Credential ****{credential.replace(/[^A-Za-z0-9]/g, "").slice(-4).toUpperCase()} · stored on this device</p></div>
            <LinkButton variant="lime" href="/">Open inbox</LinkButton>
          </div>
        ) : <>
          <Button faceId onClick={onCreate} disabled={busy || !!warn}>{busy ? "Waiting for your Face ID…" : "Create passkey with Face ID"}</Button>
          {(warn || err) && <p className="red mt8" style={{ fontSize: 14 }}>{warn || err}</p>}
        </>}
      </div>
    </div>
  );
}

// ---------- trust

export function TrustChart({ trust }: { trust: Trust }) {
  const pts = [...(trust.history || []).map((h) => ({ v: h.limit_cents, e: h.event })), { v: trust.limit_cents, e: "now" }];
  if (pts.length < 2) return <p className="muted mt12" style={{ fontSize: 14 }}>The chart starts after Celia&apos;s first scored outcome.</p>;
  const W = 350, H = 140, P = 10;
  const max = Math.max(...pts.map((p) => p.v)) * 1.1 || 1;
  const x = (n: number) => P + (n * (W - 2 * P)) / (pts.length - 1);
  const y = (v: number) => H - P - (v / max) * (H - 2 * P);
  const line = pts.map((p, n) => `${x(n)},${y(p.v)}`).join(" ");
  return (
    <svg className="chart mt16" viewBox={`0 0 ${W} ${H}`} role="img"
      aria-label={`Limit over time, from ${usd(pts[0].v)} to ${usd(trust.limit_cents)} now`}>
      <line x1={P} x2={W - P} y1={H - P} y2={H - P} stroke="#8E8E93" strokeWidth={1} />
      <polyline points={line} fill="none" stroke="#1D1D1F" strokeWidth={1.6} strokeLinejoin="round" />
      {pts.map((p, n) => p.e === "promotion" ? <circle key={n} cx={x(n)} cy={y(p.v)} r={4} fill="#1E7A34" />
        : p.e === "big_miss" ? <circle key={n} cx={x(n)} cy={y(p.v)} r={4} fill="#C4321F" />
        : p.e === "now" ? <circle key={n} cx={x(n)} cy={y(p.v)} r={5} fill="#C6FF3D" stroke="#1D1D1F" strokeWidth={1.5} /> : null)}
    </svg>
  );
}

const HIST: Record<string, [string, string]> = { big_miss: ["big miss", "Halved"], promotion: ["promotion", "Grew"], outcome: ["outcome", "Scored"] };

export function TrustView({ trust, onPromote, busy, msg, replay }: { trust: Trust; onPromote?: () => void; busy?: boolean; msg?: string; replay?: boolean }) {
  const p = trust.pending_promotion;
  return (
    <div className="scr">
      <section data-ctx="limit"><p className="eyebrow">Celia can act alone up to</p>
        <div className="huge mt8" style={{ fontSize: 64 }}>{usd(trust.limit_cents)}</div></section>
      <TrustChart trust={trust} />
      {p && <HeroCard className="mt24" data-ctx="promotion">
        <div className="hstack" style={{ alignItems: "flex-start" }}>
          <Celia mood="ask" size={40} />
          <div><p style={{ fontSize: 20, fontWeight: 500 }}>Raise Celia&apos;s limit to {usd(p.proposed_ceiling_cents)}?</p>
            <p className="soft mt8" style={{ fontSize: 15 }}>My forecasts crossed the next tier on held-out data. Earned, not given.</p></div>
        </div>
        <Button variant="lime" faceId className="mt16" onClick={onPromote} disabled={busy}>{busy ? "Waiting for your Face ID…" : "Approve with Face ID"}</Button>
      </HeroCard>}
      {msg && <p className="mt12" role="status">{msg}</p>}
      <section className="mt24" data-ctx="history">
        <SectionHeader title="History" meta={replay === false ? "LIVE" : "REPLAY"} />
        {(trust.history || []).length === 0 && <p className="empty">No changes yet.</p>}
        {(trust.history || []).map((h, n) => {
          const [what, verb] = HIST[h.event] || [h.event.replace(/_/g, " "), "Changed"];
          const cls = h.event === "big_miss" ? "red" : h.event === "promotion" ? "green" : "";
          return <div key={n} className="row"><span>{h.t} · {what}</span><span className={cls}>{verb} → {usd(h.limit_cents)}</span></div>;
        })}
      </section>
      {trust.calibration && <div data-ctx="calibration"><Row label="Calibration" value={<>Brier {trust.calibration.brier.toFixed(3)} · coverage {pct(trust.calibration.coverage)} <Pill>{trust.calibration.label.includes("replay") ? "replay" : trust.calibration.label}</Pill></>} /></div>}
    </div>
  );
}

// ---------- customer promises

export function customerLine(score: number, lateDays: number | null): string {
  if (score < 0.5) return "Breaks more promises than it keeps. Get the next one in writing.";
  if (lateDays !== null && lateDays > 2) return "Promises well, pays late. Price the risk accordingly.";
  return "Keeps promises and pays on time.";
}

export function CustomerView({ promises, meta, lateDays }: { promises: Promises; meta?: string | null; lateDays?: number | null }) {
  const late = lateDays ?? null;
  return (
    <div className="scr">
      <div className="between" style={{ alignItems: "flex-start" }}>
        <div><h1 className="title" style={{ fontSize: 28 }}>{promises.customer}</h1>
          <p className="muted" style={{ fontSize: 14 }}>{meta || promises.customer_id}</p></div>
        <Celia mood="think" size={44} />
      </div>
      <div className="tiles mt16">
        <div className="surface" data-ctx="promise_score"><div className="k">Promise score</div><div className="huge mt8" style={{ fontSize: 32 }}>{pct(promises.score)}</div>
          <div className="muted" style={{ fontSize: 13 }}>{promises.kept} kept of {promises.kept + promises.broken}</div></div>
        <div className="surface" data-ctx="days_late"><div className="k">Avg days late</div><div className="huge mt8" style={{ fontSize: 32 }}>{late === null ? "—" : late.toFixed(1)}</div>
          <div className="muted" style={{ fontSize: 13 }}>across past invoices</div></div>
      </div>
      <section className="mt24"><SectionHeader title="Promises" meta="ILLUSTRATIVE" />
        {promises.promises.map((p) => (
          <div key={p.id} className="row" data-ctx={`promise_${p.status}`}>
            <span><b style={{ color: "#1D1D1F", fontWeight: 500 }}>{usd(p.amount_cents)}</b> by {p.due_date}{p.note && <span className="muted" style={{ display: "block", fontSize: 13 }}>{maskAccounts(p.note)}</span>}</span>
            <span>{p.status === "broken" ? <Pill tone="bad">Broken</Pill> : p.status === "open" ? <Pill tone="need">Open{p.p_keep != null ? ` · ${pct(p.p_keep)} chance` : ""}</Pill> : <Pill>Kept</Pill>}</span>
          </div>))}
      </section>
      <div className="note mt24"><p className="q">Celia</p><p className="ans">{customerLine(promises.score, late)}</p></div>
    </div>
  );
}

// ---------- morning brief

export function briefHighlights(b: Brief): string[] {
  const out = [`Limit ${usd(b.limit_start_cents)} → ${usd(b.limit_end_cents)}`];
  if (b.scams_blocked) out.push(`${b.scams_blocked} scam${b.scams_blocked > 1 ? "s" : ""} blocked: hidden instructions read as data, nothing moved`);
  out.push(`${b.auto_approved} handled alone inside the limit, ${b.sent_to_you} sent to you`);
  return out;
}

export function BriefView({ brief }: { brief: Brief & { illustrative?: boolean } }) {
  return (
    <div className="scr">
      <HeroCard data-ctx="summary">
        <div className="between" style={{ alignItems: "flex-start" }}>
          <div><p className="eyebrow">Recovered overnight</p>
            <div className="huge mt8" style={{ fontSize: 52 }}>{brief.recovered_cents != null ? usd(brief.recovered_cents) : "—"}</div>
            <p className="soft mt8">While you slept, I ran the desk.</p></div>
          <Celia mood="boss" size={56} />
        </div>
      </HeroCard>
      <div className="tiles three mt16">
        <div className="surface"><div className="k">Handled</div><div className="huge mt8" style={{ fontSize: 28 }}>{brief.n_invoices}</div></div>
        <div className="surface"><div className="k">Auto</div><div className="huge mt8" style={{ fontSize: 28 }}>{brief.auto_approved}</div></div>
        <div className="surface"><div className="k">Scams blocked</div><div className="huge mt8 red" style={{ fontSize: 28 }}>{brief.scams_blocked}</div></div>
      </div>
      <section className="mt24"><SectionHeader title="Needs you · top 3" meta={`${brief.sent_to_you} SENT TO YOU`} />
        {brief.top.slice(0, 3).map((t, n) => (
          <a key={t.intent_id} className="irow" href={`/approve/${t.intent_id}`} data-ctx={`top_${n + 1}`}>
            <b>{t.customer}</b><span className="amt">{usd(t.amount_cents)}</span><span className="typ">{t.why}</span><span className="st"><Pill tone="need">Needs you</Pill></span>
          </a>))}
      </section>
      <section className="mt24"><SectionHeader title="Highlights" meta={brief.illustrative ? "ILLUSTRATIVE" : brief.label.toUpperCase()} />
        {briefHighlights(brief).map((h) => <div key={h} className="row"><span style={{ color: "#1D1D1F" }}>{h}</span><span /></div>)}
      </section>
      <p className="fine mt16">{brief.label}{brief.illustrative ? " · illustrative: the night shift endpoint isn't built yet" : ""}</p>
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
    case "signed_approval": return <>Signed with Face ID{s.signed_by ? ` by ${s.signed_by}` : ""} · hash {shortHash(s.hash, 8)}</>;
    case "intent": return <>{usd(Number(s.total_cents || 0))} · {s.intent_id} · hash {shortHash(s.hash, 8)}</>;
    case "decision": return <>{s.abstain ? "Celia abstained and asked you" : `Chose: ${maskAccounts(s.chosen_idea?.label || s.winner_id || "")}`}
      {s.n_futures ? ` · ${s.n_futures.toLocaleString()} futures per idea` : ""}
      {s.key_question && <span className="muted"> · Key question: {maskAccounts(s.key_question)}</span>}</>;
    case "news": return <>{(s.reruns || []).length === 0 ? "No news reruns"
      : (s.reruns as any[]).map((r, n) => <span key={n} className="block">{maskAccounts(newsText(r.news))} · {r.changed ? "changed the pick" : "pick held"}</span>)}</>;
    case "email": return <>{s.channel || "email"} · {s.invoice_id}{s.request_type ? ` · ${String(s.request_type).replace(/_/g, " ")}` : ""}
      {(s.flags || []).filter((f: any, n: number, all: any[]) => all.findIndex((g) => g.kind === f.kind && g.excerpt === f.excerpt) === n).map((f: any, n: number) =>
        <span key={n} className="block flag">{String(f.kind).replace(/_/g, " ")}: “{maskAccounts(f.excerpt)}” · read as data</span>)}</>;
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
    <div className="scr">
      <div className="between" style={{ alignItems: "flex-start" }}>
        <div><p className="eyebrow">Why this money moved</p>
          <h1 className="title mt8">{failed ? "Not verified" : unsigned ? "Not signed yet" : "Verified"}</h1>
          <p className="mono muted" style={{ fontSize: 11 }}>{v.id}</p></div>
        <Celia mood={failed ? "block" : unsigned ? "think" : "boss"} size={48} />
      </div>
      <section className="mt24"><SectionHeader title="Checks" meta="LEDGER" />
        {CHECKS.map(([k, title, sub]) => {
          const st = state(k);
          return <div key={k} className={`row check ${st}`} data-ctx={`check_${k}`}>
            <span><b style={{ color: "#1D1D1F", fontWeight: 600 }}>{title}</b>
              <span className="block muted" style={{ fontSize: 13 }}>{st === "ok" ? sub : st === "wait" ? "Waiting for your signature. Nothing moves until you sign." : "Failed. Nothing should move on this."}</span></span>
            <span>{st === "ok" ? <Pill tone="ok">Pass</Pill> : st === "wait" ? <Pill>Waiting</Pill> : <Pill tone="bad">Fail</Pill>}</span>
          </div>;
        })}
      </section>
      <section className="mt24"><SectionHeader title="Walking back" meta="PAYMENT → EMAIL" />
        <ol className="steps">{steps.map((s, n) => (
          <li key={n} data-ctx={`step_${s.step}`}>
            <b>{STEP_TITLE[s.step] || s.step}</b>
            <div>{stepBody(s)}</div>
            {s.event && <div className="fine">#{s.event.seq} · {utc(s.event.ts)} · {h8(s.event.hash)}</div>}
          </li>))}</ol>
      </section>
      {v.mock && <p className="fine mt16">Mock receipt · illustrative</p>}
    </div>
  );
}
