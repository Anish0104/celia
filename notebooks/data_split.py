"""Split IBM's public sample accounts-receivable dataset (simulated sample data) by date.

Oldest 70% of invoices (by InvoiceDate) -> data/ar_train.csv (fitting only)
Newest 30%                              -> data/ar_test.csv  (backtest + calibration only)
Metadata                                -> data/ar_split.json

Run from the repo root:  python notebooks/data_split.py
"""
import json
from pathlib import Path

import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "data"
# The download is plain CSV text; some copies carry an .xls extension.
CANDIDATES = ["WA_Fn-UseC_-Accounts-Receivable.csv", "WA_Fn-UseC_-Accounts-Receivable.xls"]

COLUMNS = ["countryCode", "customerID", "PaperlessDate", "invoiceNumber", "InvoiceDate", "DueDate",
           "InvoiceAmount", "Disputed", "SettledDate", "PaperlessBill", "DaysToSettle", "DaysLate"]
DATE_COLS = ["PaperlessDate", "InvoiceDate", "DueDate", "SettledDate"]
EXPECTED_ROWS = 2466
TRAIN_FRAC = 0.70


def find_source() -> Path:
    for name in CANDIDATES:
        p = DATA / name
        if p.exists():
            return p
    raise SystemExit(f"Dataset not found in {DATA}. See scripts/get_data.md.")


def main():
    src = find_source()
    df = pd.read_csv(src)
    df.columns = [c.strip() for c in df.columns]
    assert list(df.columns) == COLUMNS, f"unexpected columns: {list(df.columns)}"
    assert len(df) == EXPECTED_ROWS, f"expected {EXPECTED_ROWS} rows, got {len(df)}"

    for c in DATE_COLS:
        df[c] = pd.to_datetime(df[c], format="%m/%d/%Y")

    # Stable sort so ties keep file order; split is reproducible.
    df = df.sort_values("InvoiceDate", kind="mergesort").reset_index(drop=True)
    # Cut at the 70% row, then move every invoice from the cutoff day into test,
    # so no calendar day appears in both sets: test = InvoiceDate >= cutoff_date.
    cutoff = df["InvoiceDate"].iloc[int(round(len(df) * TRAIN_FRAC))]
    train, test = df[df["InvoiceDate"] < cutoff], df[df["InvoiceDate"] >= cutoff]

    train.to_csv(DATA / "ar_train.csv", index=False, date_format="%Y-%m-%d")
    test.to_csv(DATA / "ar_test.csv", index=False, date_format="%Y-%m-%d")

    meta = {
        "cutoff_date": cutoff.strftime("%Y-%m-%d"),
        "split_rule": "train: InvoiceDate < cutoff_date; test: InvoiceDate >= cutoff_date",
        "last_train_date": train["InvoiceDate"].iloc[-1].strftime("%Y-%m-%d"),
        "n_train": len(train),
        "n_test": len(test),
        "train_range": [train["InvoiceDate"].iloc[0].strftime("%Y-%m-%d"),
                        train["InvoiceDate"].iloc[-1].strftime("%Y-%m-%d")],
        "test_range": [test["InvoiceDate"].iloc[0].strftime("%Y-%m-%d"),
                       test["InvoiceDate"].iloc[-1].strftime("%Y-%m-%d")],
        "sort_key": "InvoiceDate",
        "date_format": "YYYY-MM-DD",
        "source_file": src.name,
        "source_note": "IBM public sample accounts-receivable dataset (simulated sample data)",
    }
    (DATA / "ar_split.json").write_text(json.dumps(meta, indent=2) + "\n")
    print(json.dumps(meta, indent=2))


if __name__ == "__main__":
    main()
