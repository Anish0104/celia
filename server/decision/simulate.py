"""Monte Carlo: cash each idea brings in, per future, vectorized with NumPy.

Common random numbers: every idea and every world uses the SAME base draws (when the customer would
pay, whether and when they go bust), so differences between ideas come from the ideas, not from noise,
and the winner moves smoothly as an assumption changes. Seeded per case: same case, same answer.
"""
from __future__ import annotations

import hashlib
from dataclasses import dataclass
from datetime import date

import numpy as np

from server.decision import assumptions as A


@dataclass
class Draws:
    n: int
    remaining: np.ndarray      # model: days from now until the customer would pay (base case)
    stretch: np.ndarray        # extra delay if we only wait (customer asked for time)
    u_default: np.ndarray      # default happens if u_default < p_default
    t_default: np.ndarray      # when (days from now), if it happens
    u_accept: np.ndarray       # discount accepted if u_accept < accept rate
    t_fast: np.ndarray         # days to pay an accepted discount
    u_break: np.ndarray        # (n, 24) plan breaks at installment k if u_break < break rate
    e_delay: np.ndarray        # (n, 24) standard exponential, scaled to the plan delay mean
    e_coll: np.ndarray         # standard exponential for collections timing
    remaining2: np.ndarray     # base delay for a balance left after a broken plan


def seed_for(case: dict) -> int:
    key = f"{case.get('case_id')}|{(case.get('invoice') or {}).get('id')}"
    return int(hashlib.sha256(key.encode()).hexdigest()[:8], 16)


def draws(case: dict, model, features: dict, as_of: date, n: int) -> Draws:
    rng = np.random.default_rng(seed_for(case))
    inv = case["invoice"]
    days_late_now = max(int(inv.get("days_late") or 0),
                        (as_of - date.fromisoformat(inv["due_date"])).days if inv.get("due_date") else 0)
    age = A.TERMS_DAYS + max(days_late_now, 0)
    asked = (case.get("request") or {}).get("type") in A.STRETCH_REQUESTS
    if asked and A.RENEW_ON_REQUEST:
        # The customer told us they cannot pay now: the data has no such customers, so the payment
        # clock restarts at the request (a fresh cycle for a customer of this profile).
        remaining = np.maximum(model.sample_total(features, 0.0, n, rng), 0.5)
    else:
        total = model.sample_total(features, age, n, rng)
        remaining = np.maximum(total - age, 0.5)
    stretch = (np.exp(np.log(A.WAIT_STRETCH_MEDIAN) + A.WAIT_STRETCH_SIGMA * rng.standard_normal(n))
               if asked else np.ones(n))
    total2 = model.sample_total(features, 0.0 if (asked and A.RENEW_ON_REQUEST) else age, n, rng)
    return Draws(n=n, remaining=remaining, stretch=stretch,
                 u_default=rng.random(n), t_default=rng.random(n) * A.HORIZON_DAYS,
                 u_accept=rng.random(n), t_fast=1 + rng.random(n) * (A.DISCOUNT_WINDOW_DAYS - 1),
                 u_break=rng.random((n, 24)), e_delay=rng.standard_exponential((n, 24)),
                 e_coll=rng.standard_exponential(n),
                 remaining2=np.maximum(total2 - (0.0 if (asked and A.RENEW_ON_REQUEST) else age), 0.5))


@dataclass
class Flows:
    """Payments per future: times (days from now) and net cash (cents), shape (n, K)."""
    t: np.ndarray
    cash: np.ndarray
    penalty: float = 0.0   # value-only cost (relationship), not cash


def flows(idea: dict, effect: str, d: Draws, case: dict, as_of: date) -> Flows:
    e = A.EFFECT[effect]
    terms = idea["terms"]
    amount = int(case["invoice"]["amount_cents"])
    typ = idea["type"]
    n = d.n
    wait_t = d.remaining * d.stretch
    if typ == "wait":
        return Flows(wait_t[:, None], np.full((n, 1), float(terms["amount_each_cents"])))
    if typ in ("discount", "refund_or_credit"):
        accept = d.u_accept < e["disc_accept"] if typ == "discount" else np.ones(n, bool)
        t = np.where(accept, d.t_fast if typ == "discount" else wait_t, wait_t)
        cash = np.where(accept, float(terms["amount_each_cents"]), float(amount))
        return Flows(t[:, None], cash[:, None])
    if typ == "payment_plan":
        k = int(terms["installments"])
        start = (date.fromisoformat(terms["start_date"]) - as_of).days
        sched = start + np.arange(k) * int(terms["interval_days"])
        t = sched[None, :] + d.e_delay[:, :k] * e["plan_delay_mean"]
        each = float(terms["amount_each_cents"])
        broken = np.cumsum(d.u_break[:, :k] < e["plan_break"], axis=1) > 0  # broken at or before k
        cash = np.where(broken, 0.0, each)
        # a broken plan: the balance comes later, like an unhelped customer from the break point
        first_break = np.where(broken.any(1), broken.argmax(1), k)
        left = (k - first_break) * each
        t_left = t[np.arange(n), np.minimum(first_break, k - 1)] + d.remaining2 * d.stretch
        t = np.c_[t, t_left]
        cash = np.c_[cash, np.where(first_break < k, left, 0.0)]
        return Flows(t, cash)
    if typ == "collections":
        t = A.COLLECTIONS_START_DAYS + A.COLLECTIONS_BASE_DAYS + d.e_coll * A.COLLECTIONS_EXTRA_MEAN_DAYS
        cash = np.full(n, amount * e["coll_rate"] * (1 - A.COLLECTIONS_FEE))
        years = float(((case.get("customer") or {}).get("years_as_customer")) or 0)
        penalty = amount * A.RELATIONSHIP_PENALTY_PER_YEAR * min(years, 10)
        return Flows(t[:, None], cash[:, None], penalty)
    raise ValueError(typ)


def realized(f: Flows, d: Draws, p_default: float) -> np.ndarray:
    """(n, K) mask of payments that actually arrive: inside the horizon and before any default."""
    defaulted = (d.u_default < p_default)[:, None]
    return (f.t < A.HORIZON_DAYS) & ~(defaulted & (f.t >= d.t_default[:, None]))


def value(f: Flows, d: Draws, p_default: float, r: float) -> np.ndarray:
    """Present value per future (cents), minus value-only penalties."""
    m = realized(f, d, p_default)
    return (f.cash * m * np.exp(-r * f.t / 365.0)).sum(1) - f.penalty


def recovered(f: Flows, d: Draws, p_default: float) -> np.ndarray:
    """Nominal cash recovered within the horizon, per future (cents)."""
    return (f.cash * realized(f, d, p_default)).sum(1)


def paths(f: Flows, d: Draws, p_default: float, k: int) -> list[list[list[int]]]:
    """Up to k downsampled futures as [[day, cumulative_cents], ...] for the River of Futures."""
    m = realized(f, d, p_default)
    defaulted = d.u_default < p_default
    idx = np.linspace(0, d.n - 1, num=min(k, d.n)).astype(int)
    out = []
    for i in idx:
        order = np.argsort(f.t[i])
        pts, cum = [[0, 0]], 0.0
        for j in order:
            if m[i, j] and f.cash[i, j] > 0:
                cum += f.cash[i, j]
                pts.append([int(round(f.t[i, j])), int(round(cum))])
        if defaulted[i] and d.t_default[i] < A.HORIZON_DAYS:
            pts.append([int(round(d.t_default[i])), int(round(cum))])
        pts = sorted(pts, key=lambda x: x[0])
        out.append(pts)
    return out
