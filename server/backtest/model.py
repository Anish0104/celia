"""Forecast model for the backtest: P(paid on time) for one invoice.

Navneet's fitted survival model (server/decision/model.json) is not available through a public
interface yet, so this is the FALLBACK MODEL: logistic regression fitted on data/ar_train.csv ONLY.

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


def fit_and_predict() -> dict:
    """Fit on train only; predict every test row. Returns train/test frames with p_on_time."""
    train, test = load_split()
    train_f = add_features(train, train)
    # test rows may use anything settled before their date (train + earlier test rows): what a live
    # system would know. Model parameters still come from train only.
    test_f = add_features(test, pd.concat([train, test]))
    model = Logistic().fit(train_f[FEATURES].to_numpy(), train_f["paid_on_time"].to_numpy())
    test_f["p_on_time"] = model.predict(test_f[FEATURES].to_numpy())
    train_f["p_on_time"] = model.predict(train_f[FEATURES].to_numpy())
    return {"train": train_f, "test": test_f, "model": model, "model_name": MODEL_NAME}
