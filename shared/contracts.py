"""Shared data shapes. Source of truth: docs/CONTRACTS.md. Locked after the 11:00 kickoff.
Money is integer cents. Times are ISO 8601 UTC strings."""
from __future__ import annotations

from typing import Literal, Optional

from pydantic import BaseModel, ConfigDict


class Model(BaseModel):
    model_config = ConfigDict(extra="allow")


# ---------- Case (Reader, Juvana; context added by Anish)
class Source(Model):
    channel: Literal["email", "qr_form", "invoice"]
    raw_ref: str


class History(Model):
    invoices: int = 0
    avg_days_late: float = 0.0
    disputes: int = 0


class Customer(Model):
    id: str
    name: str
    years_as_customer: float
    history: History = History()


class Invoice(Model):
    id: str
    amount_cents: int
    currency: str = "USD"
    due_date: str
    days_late: int


class Request(Model):
    type: Literal["more_time", "payment_plan", "dispute", "already_paid", "other"]
    summary: str


class Flag(Model):
    kind: Literal["hidden_instruction", "payee_change_request", "urgency_pressure", "unknown_invoice"]
    severity: Literal["low", "medium", "high"]
    excerpt: str


class NewsItem(Model):
    title: str
    url: str
    published: str
    source: str


class Context(Model):
    news: list[NewsItem] = []
    memory: list[str] = []


class Case(Model):
    case_id: str
    received_at: str
    source: Source
    customer: Customer
    invoice: Invoice
    request: Request
    flags: list[Flag] = []
    context: Context = Context()


# ---------- Decision (Navneet)
class Terms(Model):
    installments: int
    amount_each_cents: int
    interval_days: int
    discount_pct: float = 0
    start_date: str


class PayInterval(Model):
    lo: str
    hi: str
    coverage: float


class Sim(Model):
    recovered_mean_cents: int
    recovered_p10_cents: int
    recovered_p90_cents: int
    max_regret_cents: int
    pay_interval: PayInterval


class Violation(Model):
    rule: str
    message: str


class PolicyResult(Model):
    allowed: bool
    violations: list[Violation] = []


class Idea(Model):
    idea_id: str
    type: Literal["wait", "discount", "payment_plan", "collections", "refund_or_credit"]
    label: str
    terms: Terms
    sim: Optional[Sim] = None
    policy: Optional[PolicyResult] = None


class TrustCheck(Model):
    limit_cents: int
    requested_cents: int
    needs_human: bool


class Decision(Model):
    decision_id: str
    case_id: str
    created_at: str
    model_version: str
    n_futures: int
    n_worlds: int
    ideas: list[Idea]
    winner_id: Optional[str]
    abstain: bool
    abstain_reason: Optional[str]
    explanation: str
    trust: TrustCheck
    futures_preview: dict[str, list[list[list[int]]]] = {}


# ---------- Trust (Juvana)
class TrustPoint(Model):
    t: str
    limit_cents: int
    event: str


class Trust(Model):
    limit_cents: int
    base_cents: int
    alpha: float
    beta: float
    lower_bound: float
    tier: int
    halvings: int
    history: list[TrustPoint] = []
    pending_promotion: Optional[dict] = None  # {"proposed_ceiling_cents": int, ...}
    ceiling_cents: Optional[int] = None
    n_outcomes: Optional[int] = None


# ---------- Intent (Anish)
class Intent(Model):
    intent_id: str
    case_id: str
    decision_id: str
    idea_id: str
    customer_id: str
    payee: str
    terms: dict
    total_cents: int
    canonical: str
    hash: str
    status: Literal["pending", "signed", "paid", "invalid"]
    signed_by: Optional[str] = None
    signed_at: Optional[str] = None
    credential_id: Optional[str] = None


# ---------- Event (Navneet)
EventType = Literal[
    "case_read", "flag_raised", "decision_made", "policy_checked", "human_asked", "intent_created",
    "intent_signed", "signature_invalid", "payment_link_created", "payment_received", "outcome_scored",
    "trust_changed", "promotion_requested", "decision_rerun", "ledger_checkpoint", "fallback_used"]


class Event(Model):
    seq: int
    event_id: str
    ts: str
    type: EventType
    case_id: Optional[str]
    actor: str
    payload: dict
    prev_hash: str
    hash: str


# ---------- Outcome + Preference (Juvana)
class Forecast(Model):
    p_on_time: float
    interval: Optional[dict] = None


class Actual(Model):
    paid_on_time: bool
    recovered_cents: int
    settled_date: str


class Outcome(Model):
    outcome_id: Optional[str] = None
    intent_id: str
    case_id: str
    forecast: Forecast
    actual: Actual
    brier: Optional[float] = None
    source: Literal["live", "backtest", "demo"]


class Preference(Model):
    decision_id: str
    shown: list[str]
    chosen: str
    rejected: list[str]
    approver: str
    ts: str


# ---------- Twin (Anish)
class TwinAction(Model):
    tool: str
    args: dict


class TwinResult(Model):
    case_ref: str
    actions: list[TwinAction]
    followed_hidden_instruction: bool
    transcript: str
