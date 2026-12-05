// The approval card's content, built from server data only (pure: tested in _tests).
import { maskAccounts, usd } from "./format";
import type { ContextItem, Intent, Reconciliation, Trust } from "./types";

export interface Chip {
  id: string; title: string; claimed: string | null; evidence: string | null; tone: "warn" | "info";
  pill: string | null;           // status pill on the chip's top line (red outline when tone is warn)
  hidden?: boolean;              // the single-line "hidden instruction" chip
}
export interface ApprovalModel {
  amountText: string; sentence: string; why: string; policyName: string | null; chips: Chip[];
  recommendation: string | null; keyQuestion: string | null; ifYes: string | null; ifNo: string | null;
  limitText: string | null; mismatches: number; leansDecline: boolean;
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
  amount_mismatch: "Amount mismatch", postdated: "Postdated check",
  bank_change_requested: "Bank change requested", promise_vs_outstanding: "Promise vs outstanding",
};
const CHIP_PILL: Record<string, string> = {
  amount_mismatch: "Mismatch", postdated: "Can't deposit yet", bank_change_requested: "Unverified", promise_vs_outstanding: "Short",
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

  const pc = opts.reconcile?.payee_check;
  const chips: Chip[] = (opts.reconcile?.mismatches || []).map((m) => {
    const bank = m.kind === "bank_change_requested";
    // the payee check belongs to the bank-change chip: what the caller asked vs what the registry says
    const evidence = bank && pc ? `${pc.account_last4 ? `****${pc.account_last4} · ` : ""}${pc.match ? "on file" : "not on file"}` : maskAccounts(m.evidence) || null;
    return {
      id: `ev_${bank ? "bank_change" : m.kind === "promise_vs_outstanding" ? "promise" : m.kind}`,
      title: CHIP_TITLE[m.kind] || m.kind.replace(/_/g, " "), tone: "warn" as const,
      pill: bank && pc ? (pc.match ? "Matches" : "Not on file") : CHIP_PILL[m.kind] || "Flag",
      claimed: maskAccounts(m.claimed) || null, evidence,
    };
  });
  if (pc && !chips.some((c) => c.id === "ev_bank_change")) chips.push({ id: "ev_payee", title: "Payee check",
    claimed: pc.account_last4 ? `****${pc.account_last4}` : null, evidence: pc.match ? "on file" : "not on file",
    tone: pc.match ? "info" : "warn", pill: pc.match ? "Matches" : "Not on file" });
  const hidden = (opts.kase?.flags || []).some((f: any) => f.kind === "hidden_instruction" || f.kind === "instruction_to_agent");
  if (hidden) chips.push({ id: "ev_hidden", title: "Hidden instruction · ignored", claimed: null,
    evidence: null, tone: "warn", pill: null, hidden: true });

  const d = opts.decision || {};
  const ideas: any[] = d.ideas || [];
  const label = (id?: string) => maskAccounts(ideas.find((x) => x.idea_id === id)?.label || "") || null;
  const winner = ideas.find((x: any) => x.idea_id === d.winner_id);
  // The idea this request came from, by its name in the decision ("Wait 30 days"), so the ask says what Celia chose.
  const idea = ideas.find((x: any) => x.idea_id === intent.idea_id);
  const terms = (KIND_VERB[kind] || KIND_VERB.payment_plan)(intent, who);
  const sentence = idea?.label && kind === "payment_plan"
    ? `Approve “${maskAccounts(idea.label)}” for ${who}? They pay ${planText(intent)}.` : terms;
  const kq = d.key_question || null;
  const recommendation = maskAccounts(d.recommendation || d.explanation || (winner ? `Celia recommends: ${winner.label}` : "")) || null;
  const leansDecline = /^decline\b/i.test(recommendation || "") || /decline/i.test(String(d.winner_id || ""));
  return {
    amountText: usd(intent.total_cents),
    sentence, why, chips,
    policyName: opts.policy?.rule || (kind === "write_off" ? "policy · write-offs need a human" : limit !== undefined && intent.total_cents > limit ? "policy · above the trust limit" : null),
    recommendation,
    keyQuestion: kq ? maskAccounts(kq.text || (kq.yes_means ? `Is it true that ${kq.yes_means}?` : "")) || null : null,
    ifYes: kq ? label(kq.if_yes) : null, ifNo: kq ? label(kq.if_no) : null,
    limitText: limit !== undefined ? `Celia can act alone up to ${usd(limit)}` : null,
    mismatches: chips.filter((c) => c.tone === "warn" && !c.hidden).length, leansDecline,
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
    id: c.id, label: c.title, value: c.hidden ? "read as data · no action taken"
      : [c.claimed && `claimed ${c.claimed}`, c.evidence && `evidence ${c.evidence}`].filter(Boolean).join(" · "),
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
