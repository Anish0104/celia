// Shapes the phone app reads. Real ones follow docs/CONTRACTS.md; fields marked "app" exist only in
// the app's mock data until the backend adds them.

export type IntentStatus = "pending" | "needs_approval" | "auto_approved" | "signed" | "paid" | "invalid" | "declined";

export interface Intent {
  intent_id: string;
  case_id: string;
  decision_id?: string;
  idea_id?: string;
  customer_id: string;
  invoice_id: string;
  payee: string;
  terms: Record<string, number | string>;
  total_cents: number;
  canonical?: string;
  hash: string;
  status: IntentStatus;
  signed_at?: string | null;
  created_at?: string;
  kind?: "payment_plan" | "discount" | "write_off";  // app
  customer_name?: string;                           // app
  call_id?: string;                                 // app
  policy?: { allowed: boolean; needs_human?: boolean; reason?: string; rule?: string }; // app (real: POST /policy/check)
}

export interface Mismatch { kind: string; claimed: string | null; evidence: string | null; detail: string | null }
export interface Reconciliation {
  invoice_id: string; invoice_amount_cents: number; evidenced_paid_cents: number; outstanding_cents: number;
  mismatches: Mismatch[]; payee_check?: { match: boolean; status: string; account_last4?: string };
}

export interface Trust {
  limit_cents: number; ceiling_cents?: number; tier?: number; halvings?: number;
  pending_promotion?: { proposed_ceiling_cents: number; current_ceiling_cents?: number; to_tier?: number } | null;
  history?: { t: string; limit_cents: number; event: string }[];
  calibration?: { brier: number; baseline_brier?: number; coverage: number; label: string };
}

export interface Promise_ { id: string; amount_cents: number; due_date: string; status: "kept" | "broken" | "open"; p_keep: number | null; note?: string }
export interface Promises { customer_id: string; customer: string; kept: number; broken: number; score: number; promises: Promise_[] }

export interface Brief {
  run_id: string; label: string; n_invoices: number; auto_approved: number; sent_to_you: number; scams_blocked: number;
  limit_start_cents: number; limit_end_cents: number; recovered_cents?: number;
  top: { intent_id: string; customer: string; kind: string; amount_cents: number; why: string }[];
}

export type Source = "screen" | "reader" | "ledger" | "decision" | "trust" | "promises";
export interface Ref { kind: string; id: string }
export interface ContextItem { id: string; label: string; value: string; source: Source; ref: Ref; untrusted?: boolean }

export type ScreenName = "inbox" | "approval" | "trust" | "customer" | "brief";
export interface AskResponse {
  answer: string; anchor: string | null;
  citations: { source: Source; ref_id: string; label: string }[];
  followups: string[]; refused: null | "action_not_allowed" | "not_on_screen";
  canned?: boolean; // answered from the fixture book because the server has no assistant
}

// ---------- GET /verify/{intent_id} (server/ledger/receipt.py)
export interface VerifyEvent { seq: number; ts: string; hash: string }
export interface VerifyCheck { ok: boolean; [k: string]: unknown }
export interface VerifyStep { step: "payment" | "signed_approval" | "intent" | "decision" | "news" | "email"; event?: VerifyEvent | null; [k: string]: any }
export interface Verify {
  id: string; case_id: string; verified: boolean;
  checks: { terms_match: VerifyCheck; chain_ok: VerifyCheck; checkpoint_sig_ok: VerifyCheck };
  steps: VerifyStep[]; query?: unknown; mock?: boolean;
}
