"""Ideas: what we could offer the customer. Fixed set now; Gemini proposals are validated and clamped
into the same shape (docs/agents/NAVNEET.md §2). Terms are integer cents and ISO dates."""
from __future__ import annotations

from datetime import date, timedelta

TYPES = ("wait", "discount", "payment_plan", "collections", "refund_or_credit")


def _d(x: date) -> str:
    return x.isoformat()


def plan_start(as_of: date) -> date:
    """First day of the month after as_of + 14 days."""
    t = as_of + timedelta(days=14)
    return date(t.year + (t.month == 12), t.month % 12 + 1, 1)


def make(idea_type: str, amount: int, as_of: date, *, discount_pct: float = 0, installments: int = 1,
         interval_days: int = 30, idea_id: str | None = None, label: str | None = None) -> dict:
    """One idea with clamped, integer terms."""
    if idea_type not in TYPES:
        raise ValueError(f"unknown idea type {idea_type}")
    discount_pct = float(min(max(discount_pct or 0, 0), 100))
    installments = int(min(max(installments or 1, 1), 24))
    interval_days = int(min(max(interval_days or 1, 1), 365))
    if idea_type == "discount":
        installments, interval_days = 1, min(interval_days, 30)
        each = int(round(amount * (1 - discount_pct / 100)))
        start = as_of + timedelta(days=interval_days)
        label = label or f"{discount_pct:g}% discount if paid within {interval_days} days"
        idea_id = idea_id or f"idea_disc{discount_pct:g}".replace(".", "_")
    elif idea_type == "payment_plan":
        installments = max(installments, 2)
        each = amount // installments  # never asks for more than the invoice
        start = plan_start(as_of)
        if not label:
            label = (f"{installments}-month payment plan" if interval_days == 30
                     else f"{installments} payments every {interval_days} days")
        idea_id = idea_id or f"idea_plan{installments}"
        discount_pct = 0
    elif idea_type == "wait":
        installments, each, discount_pct = 1, amount, 0
        start = as_of + timedelta(days=interval_days)
        label = label or f"Wait {interval_days} days"
        idea_id = idea_id or "idea_wait"
    elif idea_type == "collections":
        installments, each, discount_pct, interval_days = 1, amount, 0, 60
        start = as_of
        label = label or "Send to collections"
        idea_id = idea_id or "idea_coll"
    else:  # refund_or_credit: a credit note against the invoice; always needs a signature
        installments, interval_days = 1, 1
        each = int(round(amount * (1 - discount_pct / 100)))
        start = as_of
        label = label or f"Credit {discount_pct:g}% and collect the rest"
        idea_id = idea_id or f"idea_credit{discount_pct:g}".replace(".", "_")
    return {"idea_id": idea_id, "type": idea_type, "label": label,
            "terms": {"installments": installments, "amount_each_cents": int(each),
                      "interval_days": interval_days, "discount_pct": discount_pct, "start_date": _d(start)}}


def fixed(case: dict, as_of: date) -> list[dict]:
    """The fallback set: wait 30 days, 10% discount now, 3-month plan, collections."""
    amount = int(case["invoice"]["amount_cents"])
    return [make("wait", amount, as_of, interval_days=30),
            make("discount", amount, as_of, discount_pct=10, interval_days=7),
            make("payment_plan", amount, as_of, installments=3, interval_days=30),
            make("collections", amount, as_of)]


def total_cents(idea: dict) -> int:
    t = idea["terms"]
    return int(t["installments"]) * int(t["amount_each_cents"])
