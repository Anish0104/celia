"""Fit the survival model on the TRAIN split only and write server/decision/model.json.

    python -m server.decision.fit            # needs data/ar_train.csv (python notebooks/data_split.py)

Weibull AFT (lifelines) on DaysToSettle. Every invoice in the dataset is settled, so every row is an
observed event and the model cannot learn defaults (default risk is an assumption, see worlds).
Split conformal: fit on the oldest 80% of train, measure |log(actual) - log(predicted median)| on the
newest 20% (the calibration slice), and keep the 80% quantile as the interval half-width (in log days).
Juvana's backtest measures the real coverage on the test split.
"""
from __future__ import annotations

import json
import math
import sys
from pathlib import Path

import numpy as np
import pandas as pd

from server.decision.model import FEATURES, MODEL_FILE

TRAIN = Path(__file__).resolve().parents[2] / "data" / "ar_train.csv"
VERSION = "surv-weibull-v1"


def features(df: pd.DataFrame) -> pd.DataFrame:
    """Model features; a customer's history uses only invoices settled before this invoice date."""
    df = df.copy()
    for c in ("InvoiceDate", "SettledDate"):
        df[c] = pd.to_datetime(df[c])
    df = df.sort_values("InvoiceDate", kind="mergesort").reset_index(drop=True)
    avg, has = [], []
    hist = {c: g.sort_values("SettledDate") for c, g in df.groupby("customerID")}
    for cust, d in zip(df["customerID"], df["InvoiceDate"]):
        g = hist[cust]
        prior = g[g["SettledDate"] < d]
        avg.append(float(prior["DaysLate"].mean()) if len(prior) else 0.0)
        has.append(1.0 if len(prior) else 0.0)
    out = pd.DataFrame({
        "log_amount": np.log1p(df["InvoiceAmount"].astype(float)),
        "disputed": (df["Disputed"].astype(str).str.lower() == "yes").astype(float),
        "electronic": (df["PaperlessBill"].astype(str).str.lower() == "electronic").astype(float),
        "prior_avg_days_late": avg, "has_prior": has,
        "DaysToSettle": df["DaysToSettle"].clip(lower=1).astype(float),
    })
    out["E"] = 1
    return out


def fit(train_csv: Path = TRAIN, out: Path = MODEL_FILE, cal_share: float = 0.2) -> dict:
    from lifelines import WeibullAFTFitter
    X = features(pd.read_csv(train_csv, dtype={"invoiceNumber": str}))
    n_cal = max(1, int(len(X) * cal_share))
    fit_df, cal = X.iloc[:-n_cal], X.iloc[-n_cal:]
    m = WeibullAFTFitter(penalizer=0.01).fit(fit_df[FEATURES + ["DaysToSettle", "E"]], "DaysToSettle", "E")
    p = m.params_
    params = {
        "model_version": VERSION,
        "label": "Weibull AFT fitted on ar_train.csv (IBM's public sample AR dataset, simulated sample data)",
        "lambda_intercept": float(p[("lambda_", "Intercept")]),
        "lambda_coef": {f: float(p[("lambda_", f)]) for f in FEATURES},
        "rho_intercept": float(p[("rho_", "Intercept")]),
        "ranges": {f: [float(X[f].min()), float(X[f].max()), float(X[f].mean())] for f in FEATURES},
        "n_fit": int(len(fit_df)), "n_cal": int(n_cal),
    }
    pred = np.asarray(m.predict_median(cal[FEATURES])).ravel()
    resid = np.abs(np.log(cal["DaysToSettle"].to_numpy()) - np.log(pred))
    k = int(math.ceil((n_cal + 1) * 0.8)) - 1  # split-conformal quantile index
    params["conformal"] = {"target": 0.8, "q_log": float(np.sort(resid)[min(k, n_cal - 1)]),
                           "n_cal": int(n_cal), "method": "split conformal on |log residual| of median"}
    out.write_text(json.dumps(params, indent=2) + "\n")
    return params


if __name__ == "__main__":
    path = Path(sys.argv[1]) if len(sys.argv) > 1 else TRAIN
    if not path.exists():
        sys.exit(f"{path} not found: download the IBM AR CSV into data/ and run python notebooks/data_split.py")
    p = fit(path)
    print(json.dumps({k: p[k] for k in ("model_version", "n_fit", "n_cal", "conformal")}, indent=2))
