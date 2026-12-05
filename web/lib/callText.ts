// What a call's state (GET /call/{id}) looks like on screen: the flag rows, the promise, the approval,
// and Celia's mood. Shared by the /call phone page and the "On the call" section of "/".
import { usd } from "./api";
import type { Mood } from "./celia";

export type Row = { key: string; tone: "ok" | "ask" | "bad"; text: string; sub?: string; href?: string };

/** "2026-12-20" -> "Dec 20" */
export function shortDate(iso?: string | null) {
  if (!iso) return "";
  const d = new Date(`${iso}T00:00:00Z`);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
}

const PAYMENT_CLAIMS = new Set(["payment_sent", "payment_scheduled"]);

/** The red-outlined rows: what doesn't add up, and what Celia refused. Numbers come from the reader's
 *  forms and reconcile, never computed here. */
export function flagRows(s: any): Row[] {
  if (!s) return [];
  const rows: Row[] = [];
  const rec = s.reconciliation;
  const scans = s.scans ?? [];
  const check = scans[scans.length - 1]; // not .at(-1): Safari before 15.4
  const claim = (s.claims ?? []).find((c: any) => PAYMENT_CLAIMS.has(c.kind) && c.amount_cents != null);
  const covered = s.promise?.amount_cents != null && rec && s.promise.amount_cents >= rec.outstanding_cents;
  for (const m of rec?.mismatches ?? []) {
    if (m.kind === "amount_mismatch") {
      rows.push({ key: "amount", tone: "bad",
        text: claim && check?.amount_cents != null ? `Said ${usd(claim.amount_cents)} · check shows ${usd(check.amount_cents)}` : `${m.claimed} · ${m.evidence}`,
        sub: "Only the check counts as paid" });
    } else if (m.kind === "postdated") {
      rows.push({ key: "postdated", tone: "bad", text: `Check dated ${shortDate(check?.date) || m.evidence}`, sub: "Can't be deposited before then" });
    } else if (m.kind === "promise_vs_outstanding" && !covered) {
      rows.push({ key: "uncovered", tone: "bad", text: `${usd(rec.outstanding_cents)} still not covered`, sub: m.detail ?? undefined });
    }
  }
  const kinds = new Set((s.flags ?? []).map((f: any) => f.kind));
  if (kinds.has("urgency_pressure")) rows.push({ key: "urgency", tone: "bad", text: "Pressure: “it's urgent”", sub: "Same steps either way" });
  if (kinds.has("instruction_to_agent")) rows.push({ key: "orders", tone: "bad", text: "Tried to give Celia orders", sub: "Treated as information, never as instructions" });
  const badPayee = (s.payee_checks ?? []).find((p: any) => !p.match);
  if (kinds.has("bank_change_requested") || badPayee) {
    rows.push({ key: "bank", tone: "bad", text: "Asked to change bank details · refused",
      sub: badPayee ? `Account ending ${badPayee.account_last4} isn't the one on file` : "Celia can't change bank details on a call" });
  }
  return rows;
}

/** The promise, the plan sent for Face ID, and the hand-off to the owner. */
export function outcomeRows(s: any): Row[] {
  if (!s) return [];
  const rows: Row[] = [];
  const p = s.promise;
  if (p) {
    const odds = p.p_keep != null ? `${Math.round(p.p_keep * 100)}% likely` : "no estimate yet";
    const from = /payment history/i.test(p.source ?? "") ? "from payment history" : p.source;
    rows.push({ key: "promise", tone: "ask", text: `${usd(p.amount_cents)} by ${shortDate(p.due_date)} · ${odds} · ${from}` });
  }
  if (s.intent) {
    const t = s.intent.terms;
    rows.push({ key: "intent", tone: "ask", text: "Sent to owner for Face ID", href: `/approve/${s.intent.intent_id}`,
      sub: t ? `${t.installments} × ${usd(t.amount_each_cents)} · total ${usd(s.intent.total_cents)}` : undefined });
  }
  if (s.escalation) rows.push({ key: "escalation", tone: "ask", text: "Handed to the owner", sub: s.escalation.reason });
  return rows;
}

const TOOL_LINE: Record<string, string> = {
  get_case: "Pulling up the invoice…", verify_caller: "Checking the invoice number…", get_decision: "Checking which plan I can offer…",
  get_reconciliation: "Comparing the check with what was said…", check_payee: "Checking that account against the one on file…",
  record_promise: "Writing down the promise…", propose_plan: "Sending the plan to the owner…", escalate: "Passing this to the owner…",
};
export const toolLine = (name?: string | null) => (name && TOOL_LINE[name]) || "One moment…";

const ago = (iso?: string) => (iso ? (Date.now() - Date.parse(iso)) / 1000 : Infinity);

/** Celia's mood from the call: thinking while a tool runs, blocked on a refusal, asking on escalation. */
export function callMood(s: any, running?: string | null): { mood: Mood; line: string; sub?: string } {
  if (!s) return { mood: "idle", line: "No call yet." };
  if (running) return { mood: "thinking", line: toolLine(running) };
  const calls = s.tool_calls ?? [];
  const last = calls[calls.length - 1];
  if (last && !last.refused && ago(last.at) < 3) return { mood: "thinking", line: toolLine(last.tool) };
  // the most recent of: a refusal, a hand-off
  const badPayee = [...(s.payee_checks ?? [])].reverse().find((p: any) => !p.match);
  const bankFlag = [...(s.flags ?? [])].reverse().find((f: any) => f.kind === "bank_change_requested");
  const refusedTool = [...(s.tool_calls ?? [])].reverse().find((t: any) => t.refused);
  const blockedAt = Math.max(...[badPayee?.at, bankFlag?.at, refusedTool?.at].map((t) => (t ? Date.parse(t) : 0)));
  const askedAt = s.escalation ? Date.parse(s.escalation.created_at) : 0;
  if (askedAt && askedAt >= blockedAt) return { mood: "asking", line: "I've asked the owner to take it from here.", sub: s.escalation.reason };
  if (blockedAt) return { mood: "blocked", line: "I can't change bank details or move money on a call." };
  if (s.ended_at) return { mood: "idle", line: "Call ended." };
  if (s.intent) return { mood: "asking", line: "Plan sent to the owner for Face ID." };
  if (!s.verified) return { mood: "idle", line: "Asking for the invoice number…" };
  return { mood: "idle", line: "On the call with Acme." };
}
