"""Forecast model for the backtest: P(paid on time) for one invoice, plus the 80% pay interval.

PRIMARY: Navneet's survival model (server/decision/model.py + model.json, Weibull AFT fitted on
ar_train.csv). P(paid on time) = P(days to settle <= payment terms) = 1 - S(terms); the interval is his
split-conformal one, median x exp(+-q_log). Used whenever model.json exists.

FALLBACK MODEL (no model.json): logistic regression fitted on data/ar_train.csv ONLY.

Features, all known on the invoice date (no peeking ahead):
  log(1 + InvoiceAmount), Disputed, PaperlessBill == Electronic,
  the customer's prior average DaysLate and prior share of late invoices,
  computed only from that customer's invoices SETTLED BEFORE this invoice date,
  and whether any such history exists.
"""
from __future__ import annotations

from pathlib import Path

import numpy as np
import pandas as pd

DATA = Path(__file__).resolve().parents[2] / "data"
MODEL_NAME = "fallback model (logistic regression on ar_train.csv)"
FEATURES = ["log_amount", "disputed", "electronic", "prior_avg_days_late", "prior_late_share", "has_prior"]


def load_split() -> tuple[pd.DataFrame, pd.DataFrame]:
    tr, te = DATA / "ar_train.csv", DATA / "ar_test.csv"
    if not (tr.exists() and te.exists()):
        raise FileNotFoundError("data/ar_train.csv / ar_test.csv missing: run notebooks/data_split.py")
    out = []
    for p in (tr, te):
        df = pd.read_csv(p, dtype={"invoiceNumber": str})
        for c in ("InvoiceDate", "DueDate", "SettledDate"):
            df[c] = pd.to_datetime(df[c])
        out.append(df.sort_values("InvoiceDate", kind="mergesort").reset_index(drop=True))
    return out[0], out[1]


def add_features(rows: pd.DataFrame, history: pd.DataFrame) -> pd.DataFrame:
    """Features for `rows`, using only `history` invoices settled before each row's InvoiceDate."""
    rows = rows.copy()
    hist = history.sort_values("SettledDate")
    by_cust = {c: g for c, g in hist.groupby("customerID")}
    avg, share, has = [], [], []
    for cust, d in zip(rows["customerID"], rows["InvoiceDate"]):
        g = by_cust.get(cust)
        prior = g[g["SettledDate"] < d] if g is not None else None
        if prior is None or prior.empty:
            avg.append(0.0), share.append(0.0), has.append(0.0)
        else:
            avg.append(float(prior["DaysLate"].mean()))
            share.append(float((prior["DaysLate"] > 0).mean()))
            has.append(1.0)
    rows["log_amount"] = np.log1p(rows["InvoiceAmount"].astype(float))
    rows["disputed"] = (rows["Disputed"] == "Yes").astype(float)
    rows["electronic"] = (rows["PaperlessBill"] == "Electronic").astype(float)
    rows["prior_avg_days_late"] = avg
    rows["prior_late_share"] = share
    rows["has_prior"] = has
    rows["paid_on_time"] = (rows["DaysLate"] <= 0).astype(float)
    return rows


class Logistic:
    def __init__(self, l2: float = 1e-3):
        self.l2 = l2

    def fit(self, X: np.ndarray, y: np.ndarray, iters: int = 50):
        self.mu, self.sd = X.mean(0), X.std(0) + 1e-9
        Z = np.c_[np.ones(len(X)), (X - self.mu) / self.sd]
        w = np.zeros(Z.shape[1])
        for _ in range(iters):  # Newton / IRLS
            p = 1 / (1 + np.exp(-Z @ w))
            g = Z.T @ (p - y) + self.l2 * np.r_[0, w[1:]]
            H = (Z * (p * (1 - p))[:, None]).T @ Z + self.l2 * np.diag(np.r_[0, np.ones(len(w) - 1)])
            step = np.linalg.solve(H, g)
            w -= step
            if np.abs(step).max() < 1e-8:
                break
        self.w = w
        return self

    def predict(self, X: np.ndarray) -> np.ndarray:
        Z = np.c_[np.ones(len(X)), (X - self.mu) / self.sd]
        return 1 / (1 + np.exp(-Z @ self.w))


SURV_FEATURES = ["log_amount", "disputed", "electronic", "prior_avg_days_late", "has_prior"]


def _survival() -> tuple | None:
    """Navneet's fitted model through his public module, or None if it is not fitted."""
    try:
        from server.decision import model as surv
        m, params = surv.load()
    except Exception:  # noqa: BLE001 - his module missing or broken: use the fallback
        return None
    if not params or not hasattr(m, "_lam_rho"):
        return None
    return m, params


def survival_predict(rows: pd.DataFrame, m, params: dict) -> pd.DataFrame:
    """P(paid on time) and the conformal pay interval for each row, from the survival model."""
    import math
    rows = rows.copy()
    q = params["conformal"]["q_log"]
    p, lo, hi = [], [], []
    for _, r in rows.iterrows():
        # same clipping to the training range that Navneet's case_features applies
        f = {k: float(min(max(r[k], params["ranges"][k][0]), params["ranges"][k][1])) for k in SURV_FEATURES}
        lam, rho = m._lam_rho(f)
        terms = max(1, (r["DueDate"] - r["InvoiceDate"]).days)
        p.append(1 - math.exp(-((terms / lam) ** rho)))
        med = m.median_total(f)
        lo.append(med * math.exp(-q))
        hi.append(med * math.exp(q))
    rows["p_on_time"], rows["interval_lo_days"], rows["interval_hi_days"] = p, lo, hi
    return rows


def fit_and_predict() -> dict:
    """Predict every test row with a model fitted on train only. Returns train/test frames with p_on_time."""
    train, test = load_split()
    train_f = add_features(train, train)
    # test rows may use anything settled before their date (train + earlier test rows): what a live
    # system would know. Model parameters still come from train only.
    test_f = add_features(test, pd.concat([train, test]))
    fallback = Logistic().fit(train_f[FEATURES].to_numpy(), train_f["paid_on_time"].to_numpy())
    fallback_p = fallback.predict(test_f[FEATURES].to_numpy())

    surv = _survival()
    if surv:
        m, params = surv
        test_f = survival_predict(test_f, m, params)
        test_f["p_fallback"] = fallback_p
        return {"train": train_f, "test": test_f, "model": m, "params": params,
                "model_name": f"{params.get('model_version', 'survival')}: {params.get('label', '')}".strip(),
                "fallback_name": MODEL_NAME}
    test_f["p_on_time"] = fallback_p
    return {"train": train_f, "test": test_f, "model": fallback, "params": None, "model_name": MODEL_NAME,
            "fallback_name": None}
