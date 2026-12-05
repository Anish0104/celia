"""p_pay_by: the chance a customer pays an amount by a date, from the survival model.

Used by the call scene's promise card ("Acme says $16,000 by Dec 15: how likely is that?").
All numbers come from code: the fitted Weibull AFT model (server/decision/model.json; placeholder
log-normal without it), the customer's own history, and the default-risk assumption of the grid.

Two readings are returned, both from the model:
- p: the promise treated like a new invoice: chance of paying within `days` from now.
- on_time_rate: the promise treated like a due date: how often a customer like this pays within
  normal 30-day terms.
The clock starts today: the customer is making a fresh promise (same rule as RENEW_ON_REQUEST in
assumptions.py, since the dataset has no customers who said they could not pay).
The dataset has no defaults, so `p` is the timing estimate alone, and `p_with_default_risk` applies
the grid's default-risk levels (a customer who goes bust before paying does not pay).
"""
from __future__ import annotations

from datetime import date, datetime, timezone
from typing import Optional

import numpy as np

from server.decision import assumptions as A
from server.decision import model as M

N = 20_000


def _today() -> date:
    return datetime.now(timezone.utc).date()


def customer_profile(customer_id: str) -> Optional[dict]:
    """{customer, invoice} for the customer: their open case first, else our records."""
    from server.decision import api as decision
    oc = decision.latest_for_customer(customer_id)
    if oc:
        try:
            from server.reader import api as reader
            case = reader.get_case(oc["case_id"])
            if (case.get("customer") or {}).get("id") == customer_id:
                return case
        except Exception:  # noqa: BLE001
            pass
    try:
        from server.reader import records
        demo = records._demo()
        rec = next((r for r in demo.values() if (r.get("customer") or {}).get("id") == customer_id), None)
        if rec:
            return rec
    except Exception:  # noqa: BLE001
        pass
    return None


def p_pay_by(customer_id: str, amount_cents: int, due_date: str, as_of: Optional[date] = None) -> dict:
    as_of = as_of or _today()
    due = date.fromisoformat(str(due_date)[:10])
    days = (due - as_of).days
    profile = customer_profile(customer_id)
    mdl, params = M.load()
    base = {"customer_id": customer_id, "amount_cents": int(amount_cents), "due_date": due.isoformat(),
            "as_of": as_of.isoformat(), "days": days, "model_version": mdl.version, "model_label": mdl.label,
            "known_customer": profile is not None, "label": "model estimate",
            "method": "survival model on IBM's public sample AR dataset; clock starts at the promise"}
    if days < 0:
        return {**base, "p": 0.0, "p_with_default_risk": {"low": 0.0, "high": 0.0, "levels": A.P_DEFAULT},
                "median_days": None, "note": "due date is in the past"}
    case = {"customer": (profile or {}).get("customer") or {"id": customer_id},
            "invoice": {"amount_cents": int(amount_cents)}, "request": {"type": "payment_plan"}}
    feats = M.case_features(case, getattr(mdl, "p", None))
    seed = int.from_bytes(f"{customer_id}|{amount_cents}|{due}".encode()[:8].ljust(8, b"\0"), "little") % 2**32
    rng = np.random.default_rng(seed)
    t = mdl.sample_total(feats, 0.0, N, rng)               # days from the promise until payment
    paid = t <= days + 1                                    # paid by the end of the due date
    p = float(paid.mean())
    u_default, t_default = rng.random(N), rng.random(N) * A.HORIZON_DAYS
    with_default = {pd: float((paid & ~((u_default < pd) & (t_default < t))).mean()) for pd in A.P_DEFAULT}
    on_time = float((t <= A.TERMS_DAYS).mean())             # paid within normal 30-day terms
    return {**base, "p": round(p, 4),
            "on_time_rate": round(on_time, 4),
            "readings": {"p": "promise treated like a new invoice: chance of paying within `days` from now",
                         "on_time_rate": "promise treated like a due date: how often a customer like this "
                                         "pays within normal 30-day terms (does not depend on the date)"},
            "p_with_default_risk": {"low": round(min(with_default.values()), 4),
                                    "high": round(max(with_default.values()), 4), "levels": A.P_DEFAULT},
            "median_days": round(float(np.median(t)), 1),
            "profile": {"avg_days_late": float(feats.get("prior_avg_days_late", 0)),
                        "has_history": bool(feats.get("has_prior"))}}
