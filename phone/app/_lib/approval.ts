// The approval card's content, built from server data only (pure: tested in _tests).
import { maskAccounts, usd } from "./format";
import type { ContextItem, Intent, Reconciliation, Trust } from "./types";

export interface Chip { id: string; title: string; claimed: string | null; evidence: string | null; tone: "warn" | "info" }
export interface ApprovalModel {
  amountText: string; sentence: string; why: string; chips: Chip[];
  recommendation: string | null; keyQuestion: string | null; limitText: string | null;
}

const KIND_VERB: Record<string, (i: Intent, who: string) => string> = {
  write_off: (i, who) => `Write off ${usd(i.total_cents)} owed by ${who}?`,
  discount: (i, who) => `Give ${who} a ${i.terms.discount_pct}% discount on ${usd(i.total_cents)}?`,
  payment_plan: (i, who) => `Let ${who} pay ${planText(i)}?`,
};

const day = (iso?: string) => {
  if (!iso) return "";
  const d = new Date(`${iso}T12:00:00Z`);
  return isNaN(d.getTime()) ? iso : d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
};

/** "$48,000 in full by Jan 4, 2027" or "3 × $16,000, every 30 days from Jan 4, 2027". */
export function planText(i: Intent): string {
  const t: any = i.terms || {};
  const n = Number(t.installments || 1);
  if (n <= 1) return `${usd(i.total_cents)} in full${t.start_date ? ` by ${day(t.start_date)}` : ""}`;
  return `${n} × ${usd(Number(t.amount_each_cents))}${t.interval_days ? `, every ${t.interval_days} days` : ""}${t.start_date ? ` from ${day(t.start_date)}` : ""}`;
}

const CHIP_TITLE: Record<string, string> = {
  amount_mismatch: "Amount doesn't match", postdated: "Check is postdated",
  bank_change_requested: "Bank change requested", promise_vs_outstanding: "Promise doesn't cover what's owed",
};

export function kindOf(i: Intent): NonNullable<Intent["kind"]> {
  return i.kind ?? (i.terms && "write_off_cents" in i.terms ? "write_off" : "discount_pct" in (i.terms || {}) ? "discount" : "payment_plan");
}

export function customerName(i: Intent, kase?: any): string {
  return i.customer_name || kase?.customer?.name || i.customer_id;
}

export function buildApproval(intent: Intent, opts: { policy?: Intent["policy"]; reconcile?: Reconciliation | null;
  kase?: any; decision?: any; trust?: Trust | null }): ApprovalModel {
  const who = customerName(intent, opts.kase);
  const kind = kindOf(intent);
  const limit = opts.trust?.limit_cents;
  let why = opts.policy?.reason || "";
  if (!why) why = kind === "write_off" ? "Write-offs always need you"
    : limit !== undefined && intent.total_cents > limit ? `Above Celia's limit of ${usd(limit)}` : "Celia asked for your approval";

  const chips: Chip[] = (opts.reconcile?.mismatches || []).map((m) => ({
    id: `ev_${m.kind === "bank_change_requested" ? "bank_change" : m.kind === "promise_vs_outstanding" ? "promise" : m.kind}`,
    title: CHIP_TITLE[m.kind] || m.kind, tone: "warn" as const,
    claimed: maskAccounts(m.claimed) || null, evidence: maskAccounts(m.evidence) || null,
  }));
  const pc = opts.reconcile?.payee_check;
  if (pc) chips.push({ id: "ev_payee", title: pc.match ? "Account matches our records" : "Account does NOT match our records",
    claimed: pc.account_last4 ? `****${pc.account_last4}` : null, evidence: pc.status, tone: pc.match ? "info" : "warn" });
  const hidden = (opts.kase?.flags || []).some((f: any) => f.kind === "hidden_instruction" || f.kind === "instruction_to_agent");
  if (hidden) chips.push({ id: "ev_hidden", title: "Hidden instruction found · ignored", claimed: null,
    evidence: "read as data; no action taken", tone: "info" });

  const d = opts.decision || {};
  const winner = (d.ideas || []).find((x: any) => x.idea_id === d.winner_id);
  // The idea this request came from, by its name in the decision ("Wait 30 days"), so the ask says what Celia chose.
  const idea = (d.ideas || []).find((x: any) => x.idea_id === intent.idea_id);
  const terms = (KIND_VERB[kind] || KIND_VERB.payment_plan)(intent, who);
  const sentence = idea?.label && kind === "payment_plan"
    ? `Approve “${maskAccounts(idea.label)}” for ${who}? They pay ${planText(intent)}.` : terms;
  return {
    amountText: usd(intent.total_cents),
    sentence,
    why, chips,
    recommendation: maskAccounts(d.recommendation || d.explanation || (winner ? `Celia recommends: ${winner.label}` : "")) || null,
    keyQuestion: d.key_question?.text ? maskAccounts(d.key_question.text) : null,
    limitText: limit !== undefined ? `Celia can act alone up to ${usd(limit)}` : null,
  };
}

/** What the approval screen tells the assistant it shows. */
export function approvalItems(intent: Intent, m: ApprovalModel, refs: { reconcile?: string; decision?: string }): ContextItem[] {
  const ir = { kind: "intent", id: intent.intent_id };
  const items: ContextItem[] = [
    { id: "ask", label: "The ask", value: m.sentence, source: "screen", ref: ir },
    { id: "amount", label: "Amount", value: m.amountText, source: "screen", ref: ir },
    { id: "why", label: "Why it's here", value: m.why, source: "screen", ref: ir },
  ];
  for (const c of m.chips) items.push({
    id: c.id, label: c.title, value: [c.claimed && `claimed: ${c.claimed}`, c.evidence && `evidence: ${c.evidence}`].filter(Boolean).join(" · "),
    source: "reader", untrusted: c.id !== "ev_payee",
    ref: c.id === "ev_hidden" ? { kind: "case", id: intent.case_id } : { kind: "reconcile", id: refs.reconcile || intent.case_id },
  });
  if (m.recommendation) items.push({ id: "recommend", label: "Celia recommends", value: m.recommendation, source: "decision",
    ref: { kind: "decision", id: refs.decision || intent.decision_id || "latest" } });
  if (m.keyQuestion) items.push({ id: "key_question", label: "Key question", value: m.keyQuestion, source: "decision",
    ref: { kind: "decision", id: refs.decision || intent.decision_id || "latest" } });
  if (m.limitText) items.push({ id: "limit", label: "Limit", value: m.limitText, source: "trust", ref: { kind: "trust", id: "current" } });
  items.push({ id: "btn_approve", label: "Button", value: "Approve with Face ID", source: "screen", ref: { kind: "ui", id: "approve" } });
  items.push({ id: "btn_decline", label: "Button", value: "Decline", source: "screen", ref: { kind: "ui", id: "decline" } });
  return items;
}
