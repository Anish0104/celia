"""Survival model: days from invoice date to settlement.

Fitted: lifelines WeibullAFTFitter on data/ar_train.csv (run `python -m server.decision.fit`), saved to
server/decision/model.json. Until that file exists: the placeholder log-normal from docs/DATA.md §1,
labeled "placeholder-lognormal-v1".

Fitted on IBM's public sample accounts-receivable dataset (simulated sample data). Its invoices are
small (tens of dollars), so a case amount outside the training range is clipped to it.
"""
from __future__ import annotations

import json
import math
from functools import lru_cache
from pathlib import Path

import numpy as np
from scipy import stats

from server.decision import assumptions as A

MODEL_FILE = Path(__file__).parent / "model.json"
FEATURES = ["log_amount", "disputed", "electronic", "prior_avg_days_late", "has_prior"]


def case_features(case: dict, train: dict | None = None) -> dict:
    cust = case.get("customer") or {}
    hist = cust.get("history") or {}
    inv = case.get("invoice") or {}
    amount = max(1.0, (inv.get("amount_cents") or 0) / 100)
    f = {
        "log_amount": math.log1p(amount),
        "disputed": 1.0 if (case.get("request") or {}).get("type") == "dispute" else 0.0,
        "electronic": None,  # unknown for a live case: use the training mean
        "prior_avg_days_late": float(hist.get("avg_days_late") or 0.0),
        "has_prior": 1.0 if (hist.get("invoices") or 0) > 0 else 0.0,
    }
    if train:
        for k, (lo, hi, mean) in train.get("ranges", {}).items():
            if f.get(k) is None:
                f[k] = mean
            f[k] = float(min(max(f[k], lo), hi))
    f["electronic"] = 0.5 if f["electronic"] is None else f["electronic"]
    return f


class Placeholder:
    version = "placeholder-lognormal-v1"
    label = "placeholder log-normal (median 45, mean 51 days); not fitted"

    def __init__(self):
        self.sigma = math.sqrt(2 * math.log(A.PLACEHOLDER_MEAN_DAYS / A.PLACEHOLDER_MEDIAN_DAYS))

    def _mu(self, f: dict) -> float:
        # Customers who were late before stay late; disputes slow payment. Illustrative effects.
        return (math.log(A.PLACEHOLDER_MEDIAN_DAYS) + 0.02 * (f["prior_avg_days_late"] - 5.0)
                + 0.2 * f["disputed"])

    def sample_total(self, f: dict, age: float, n: int, rng: np.random.Generator) -> np.ndarray:
        """Days from invoice date to settlement, given it is still unpaid at `age` days."""
        mu = self._mu(f)
        lo = stats.norm.cdf((math.log(max(age, 1e-6)) - mu) / self.sigma)
        u = lo + (1 - lo) * rng.random(n)
        u = np.clip(u, 1e-12, 1 - 1e-12)
        return np.exp(mu + self.sigma * stats.norm.ppf(u))

    def median_total(self, f: dict) -> float:
        return math.exp(self._mu(f))


class Weibull:
    """lifelines Weibull AFT: S(t) = exp(-(t/lambda)^rho), lambda = exp(b0 + b.x), rho = exp(r0)."""

    def __init__(self, params: dict):
        self.p = params
        self.version = params.get("model_version", "surv-weibull-v1")
        self.label = params.get("label", "Weibull AFT fitted on ar_train.csv")

    def _lam_rho(self, f: dict) -> tuple[float, float]:
        lam = self.p["lambda_intercept"] + sum(self.p["lambda_coef"][k] * f[k] for k in self.p["lambda_coef"])
        return math.exp(lam), math.exp(self.p["rho_intercept"])

    def sample_total(self, f: dict, age: float, n: int, rng: np.random.Generator) -> np.ndarray:
        lam, rho = self._lam_rho(f)
        u = np.clip(rng.random(n), 1e-12, 1.0)
        return lam * ((max(age, 0.0) / lam) ** rho - np.log(u)) ** (1.0 / rho)

    def median_total(self, f: dict) -> float:
        lam, rho = self._lam_rho(f)
        return lam * math.log(2) ** (1.0 / rho)


@lru_cache(maxsize=1)
def load():
    """The fitted model if model.json exists, else the placeholder."""
    if MODEL_FILE.exists():
        try:
            params = json.loads(MODEL_FILE.read_text())
            return Weibull(params), params
        except Exception:  # noqa: BLE001 - a broken file falls back to the placeholder
            pass
    return Placeholder(), None


def reload():
    load.cache_clear()
    return load()
