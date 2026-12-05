"""Trust engine math (pure functions; used by the live API and the backtest replay).

State: Beta(alpha, beta) over "how often our forecasts are right", plus halvings and an approved tier.

Per scored outcome:
    w = clamp(amount_cents / 1_000_000, 0.2, 5)     larger invoices count more
    s = 1 - brier
    alpha += w * s ;  beta += w * (1 - s)
Limit:
    lower = Beta.ppf(0.10, alpha, beta)
    limit = base_cents * min(lower, cap(tier)) * 0.5 ** halvings
where cap(tier) is the next promotion threshold not yet approved by a human (0.5, 0.65, 0.8, then 1).
So the limit can grow on its own only up to the next threshold; going past it needs
POST /trust/promotion/approve. When lower crosses that threshold we raise promotion_requested.

Big miss: p_on_time >= 0.8 and the customer did not pay on time -> halvings += 1.
Three good outcomes in a row (brier <= GOOD_BRIER) -> halvings -= 1 (min 0).
Rejections never reach this module: only scored forecasts move trust.
"""
from __future__ import annotations

import copy

from scipy.stats import beta as beta_dist

BASE_CENTS = 5_000_000
THRESHOLDS = [0.5, 0.65, 0.8]
QUANTILE = 0.10
BIG_MISS_P = 0.8
GOOD_BRIER = 0.16          # |p - y| <= 0.4: the forecast leaned the right way with some confidence
GOOD_STREAK_TO_RECOVER = 3


def fresh() -> dict:
    return {"alpha": 1.0, "beta": 1.0, "base_cents": BASE_CENTS, "halvings": 0, "tier": 0,
            "good_streak": 0, "pending_promotion": None, "n_outcomes": 0, "history": []}


def lower_bound(state: dict) -> float:
    return float(beta_dist.ppf(QUANTILE, state["alpha"], state["beta"]))


def _cap(tier: int) -> float:
    return THRESHOLDS[tier] if tier < len(THRESHOLDS) else 1.0


def ceiling_cents(state: dict, tier: int | None = None) -> int:
    """The most the limit can reach at this tier before the next human approval."""
    t = state["tier"] if tier is None else tier
    return int(round(state["base_cents"] * _cap(t) * 0.5 ** state["halvings"]))


def limit_cents(state: dict, tier: int | None = None) -> int:
    t = state["tier"] if tier is None else tier
    lb = min(lower_bound(state), _cap(t))
    return int(round(state["base_cents"] * lb * 0.5 ** state["halvings"]))


def weight(amount_cents: int) -> float:
    return min(max(amount_cents / 1_000_000, 0.2), 5.0)


def brier(p_on_time: float, paid_on_time: bool) -> float:
    return round((float(p_on_time) - (1.0 if paid_on_time else 0.0)) ** 2, 6)


def _point(state: dict, t: str, event: str, **extra) -> dict:
    return {"t": t, "limit_cents": limit_cents(state), "event": event, **extra}


def _check_promotion(state: dict, t: str) -> list[dict]:
    """If lower crossed the next unapproved threshold, ask a human. Returns events."""
    tier = state["tier"]
    if tier >= len(THRESHOLDS) or state["pending_promotion"]:
        return []
    lb = lower_bound(state)
    if lb < THRESHOLDS[tier]:
        return []
    proposal = {"to_tier": tier + 1, "threshold": THRESHOLDS[tier],
                "current_limit_cents": limit_cents(state),
                "proposed_limit_cents": limit_cents(state, tier + 1),
                "current_ceiling_cents": ceiling_cents(state),
                "proposed_ceiling_cents": ceiling_cents(state, tier + 1), "requested_at": t}
    state["pending_promotion"] = proposal
    state["history"].append(_point(state, t, "promotion_requested",
                                   proposed_ceiling_cents=proposal["proposed_ceiling_cents"]))
    return [{"type": "promotion_requested", "payload": {**proposal, "lower_bound": round(lb, 4)}}]


def apply_outcome(state: dict, p_on_time: float, paid_on_time: bool, amount_cents: int, t: str) -> tuple[dict, list]:
    """Score one outcome. Returns (new_state, events). events: [{"type", "payload"}] for the ledger."""
    s0 = state
    state = copy.deepcopy(state)
    before = limit_cents(s0)
    b = brier(p_on_time, paid_on_time)
    w = weight(amount_cents)
    state["alpha"] += w * (1 - b)
    state["beta"] += w * b
    state["n_outcomes"] += 1
    events: list[dict] = []
    label = "outcome"

    if p_on_time >= BIG_MISS_P and not paid_on_time:
        state["halvings"] += 1
        state["good_streak"] = 0
        label = "big_miss"
    elif b <= GOOD_BRIER:
        state["good_streak"] += 1
        if state["good_streak"] >= GOOD_STREAK_TO_RECOVER and state["halvings"] > 0:
            state["halvings"] -= 1
            state["good_streak"] = 0
            label = "halving_recovered"
    else:
        state["good_streak"] = 0

    after = limit_cents(state)
    state["history"].append(_point(state, t, label, brier=b))
    events.append({"type": "trust_changed", "payload": {
        "event": label, "brier": b, "weight": round(w, 4), "p_on_time": p_on_time,
        "paid_on_time": paid_on_time, "limit_before_cents": before, "limit_after_cents": after,
        "alpha": round(state["alpha"], 4), "beta": round(state["beta"], 4),
        "lower_bound": round(lower_bound(state), 4), "halvings": state["halvings"], "tier": state["tier"]}})
    events += _check_promotion(state, t)
    return state, events


def approve_promotion(state: dict, t: str) -> tuple[dict, list]:
    state = copy.deepcopy(state)
    p = state.get("pending_promotion")
    if not p:
        return state, []
    before = limit_cents(state)
    state["tier"] = p["to_tier"]
    state["pending_promotion"] = None
    state["history"].append(_point(state, t, "promotion"))
    events = [{"type": "trust_changed", "payload": {"event": "promotion_approved", "tier": state["tier"],
                                                    "limit_before_cents": before,
                                                    "limit_after_cents": limit_cents(state)}}]
    events += _check_promotion(state, t)
    return state, events


def to_trust(state: dict) -> dict:
    """State -> the Trust contract shape (plus a few extra fields the UI can use)."""
    out = {"limit_cents": limit_cents(state), "base_cents": state["base_cents"],
           "alpha": round(state["alpha"], 4), "beta": round(state["beta"], 4),
           "lower_bound": round(lower_bound(state), 4), "tier": state["tier"], "halvings": state["halvings"],
           "history": [{"t": h["t"], "limit_cents": h["limit_cents"], "event": h["event"]}
                       for h in state["history"]],
           "ceiling_cents": ceiling_cents(state),
           "pending_promotion": state.get("pending_promotion"), "n_outcomes": state["n_outcomes"]}
    if state.get("seeded_from"):
        out["seeded_from"] = state["seeded_from"]
    return out
