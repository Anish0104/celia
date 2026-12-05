# Getting the data

We use IBM's public sample accounts-receivable dataset (simulated sample data).
The raw file is not committed because its license is unclear.

1. On Kaggle, search "accounts receivable" and find the IBM / Watson Analytics sample. The file is
   `WA_Fn-UseC_-Accounts-Receivable.csv`. Some copies use an `.xls` extension, but the content is
   still plain CSV.
2. Put it in `data/`.
3. From the repo root, run `python notebooks/data_split.py`.

This writes:
- `data/ar_train.csv`: the oldest invoices, for fitting only
- `data/ar_test.csv`: the newest invoices, for backtest and calibration only
- `data/ar_split.json`: the cutoff date, row counts and split rule. This file is committed.

The script checks for 2,466 rows and the 12 expected columns. The split is deterministic:
train is InvoiceDate < 2013-05-06 (1,725 rows) and test is InvoiceDate >= 2013-05-06 (741 rows).
Dates are written as YYYY-MM-DD.
