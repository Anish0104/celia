"""Preference learning: a tiny Bradley-Terry model over idea features.

P(a beats b) = sigmoid(w . (phi(a) - phi(b))), fitted on pairwise choices (chosen beats each rejected).
phi = idea type x customer bucket (loyal: >= 5 years, else new), plus discount_pct/10 and installments/6.

The model only REORDERS ideas that are already near-tied on regret. It never edits an idea.
"""
from __future__ import annotations

import numpy as np

TYPES = ["wait", "discount", "payment_plan", "collections", "refund_or_credit"]
BUCKETS = ["new", "loyal"]
LOYAL_YEARS = 5
L2 = 1.0

# Scripted demo choices (labelled "seed"); live approve/reject clicks are added on top.
SEED = [
    {"bucket": "loyal", "chosen": {"type": "payment_plan", "installments": 3, "discount_pct": 0},
     "rejected": {"type": "collections", "installments": 1, "discount_pct": 0},
     "why": "approver rejects collections for loyal customers"},
    {"bucket": "loyal", "chosen": {"type": "wait", "installments": 1, "discount_pct": 0},
     "rejected": {"type": "collections", "installments": 1, "discount_pct": 0},
     "why": "approver rejects collections for loyal customers"},
    {"bucket": "loyal", "chosen": {"type": "payment_plan", "installments": 3, "discount_pct": 0},
     "rejected": {"type": "discount", "installments": 1, "discount_pct": 10},
     "why": "approver prefers a plan to giving a loyal customer a discount"},
    {"bucket": "new", "chosen": {"type": "discount", "installments": 1, "discount_pct": 5},
     "rejected": {"type": "wait", "installments": 1, "discount_pct": 0},
     "why": "approver prefers getting paid now from newer customers"},
]


def bucket(years_as_customer) -> str:
    try:
        return "loyal" if float(years_as_customer) >= LOYAL_YEARS else "new"
    except (TypeError, ValueError):
        return "new"


def describe(idea: dict) -> dict:
    """The few fields the model uses, copied out of an idea."""
    terms = idea.get("terms") or {}
    return {"type": idea.get("type"), "installments": terms.get("installments", 1) or 1,
            "discount_pct": terms.get("discount_pct", 0) or 0}


def phi(d: dict, b: str) -> np.ndarray:
    x = np.zeros(len(TYPES) * len(BUCKETS) + 2)
    if d.get("type") in TYPES:
        x[TYPES.index(d["type"]) * len(BUCKETS) + BUCKETS.index(b)] = 1.0
    x[-2] = float(d.get("discount_pct", 0)) / 10
    x[-1] = float(d.get("installments", 1)) / 6
    return x


def fit(pairs: list[dict]) -> np.ndarray:
    """pairs: [{"bucket", "chosen": desc, "rejected": desc}] -> weights."""
    dim = len(TYPES) * len(BUCKETS) + 2
    if not pairs:
        return np.zeros(dim)
    D = np.array([phi(p["chosen"], p["bucket"]) - phi(p["rejected"], p["bucket"]) for p in pairs])
    w = np.zeros(dim)
    for _ in range(500):  # gradient ascent on the L2-penalised log-likelihood
        s = 1 / (1 + np.exp(-D @ w))
        grad = D.T @ (1 - s) - L2 * w
        w += 0.1 * grad
    return w


def score(w: np.ndarray, idea: dict, b: str) -> float:
    return float(w @ phi(describe(idea), b))
