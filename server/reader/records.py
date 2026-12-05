"""Step 4 of the quarantine read: LOOKUP, NOT TRUST.

Customer and invoice fields come only from our own records, looked up by invoice id:
  1. demo records (the illustrative Acme invoice from shared/fixtures/case.json)
  2. IBM's public sample accounts-receivable dataset (simulated sample data): data/ar_train.csv
     and data/ar_test.csv, invoice ids written as INV-<invoiceNumber>
The email can name an invoice; it can never set an amount, account or payee.
"""
from __future__ import annotations

import copy
import functools
from pathlib import Path

from shared import fixtures

DATA = Path(__file__).resolve().parents[2] / "data"


@functools.lru_cache(maxsize=1)
def _demo() -> dict:
    case = fixtures.load("case")
    inv = case["invoice"]
    return {inv["id"]: {"customer": case["customer"], "invoice": inv,
                        "record_source": "demo record (illustrative invoice)"}}


@functools.lru_cache(maxsize=1)
def _ar():
    """Index the AR split by invoice number. Returns None if the split files are absent."""
    import pandas as pd
    paths = [DATA / "ar_train.csv", DATA / "ar_test.csv"]
    if not all(p.exists() for p in paths):
        return None
    df = pd.concat([pd.read_csv(p, dtype={"invoiceNumber": str}) for p in paths], ignore_index=True)
    for c in ("InvoiceDate", "DueDate", "SettledDate"):
        df[c] = pd.to_datetime(df[c])
    df = df.sort_values("InvoiceDate", kind="mergesort").reset_index(drop=True)
    return df


def _ar_record(number: str) -> dict | None:
    df = _ar()
    if df is None:
        return None
    hits = df[df["invoiceNumber"] == number]
    if hits.empty:
        return None
    row = hits.iloc[0]
    cust = df[df["customerID"] == row["customerID"]]
    # history = this customer's invoices settled BEFORE this invoice was issued (no peeking ahead)
    prior = cust[cust["SettledDate"] < row["InvoiceDate"]]
    first = cust["InvoiceDate"].min()
    years = round((row["InvoiceDate"] - first).days / 365.25, 1)
    return {
        "customer": {
            "id": str(row["customerID"]),
            "name": f"Customer {row['customerID']}",
            "years_as_customer": years,
            "history": {"invoices": int(len(prior)),
                        "avg_days_late": round(float(prior["DaysLate"].mean()), 1) if len(prior) else 0.0,
                        "disputes": int((prior["Disputed"] == "Yes").sum())},
        },
        "invoice": {
            "id": f"INV-{number}",
            "amount_cents": int(round(float(row["InvoiceAmount"]) * 100)),
            "currency": "USD",
            "due_date": row["DueDate"].strftime("%Y-%m-%d"),
            "days_late": int(row["DaysLate"]),
        },
        "record_source": "IBM public sample accounts-receivable dataset (simulated sample data)",
    }


def lookup(invoice_ref: str | None) -> dict | None:
    """invoice_ref like 'INV-4471' -> {"customer", "invoice", "record_source"} or None if unknown."""
    if not invoice_ref:
        return None
    demo = _demo()
    if invoice_ref in demo:
        return copy.deepcopy(demo[invoice_ref])
    number = invoice_ref.split("-", 1)[-1]
    return _ar_record(number)
