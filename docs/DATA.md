# Data

You only need one downloaded dataset. Everything else is live from sponsor tools or something we create.

## 1. Must have: past invoice payments (owner: JUVANA)

**IBM sample "Accounts Receivable" dataset** (search Kaggle for "accounts receivable" and look for the IBM / Watson Analytics sample, file usually named `WA_Fn-UseC_-Accounts-Receivable.csv`).

- **Size:** 2,466 invoices, 12 columns.
- **Columns:** `countryCode`, `customerID`, `PaperlessDate`, `invoiceNumber`, `InvoiceDate`, `DueDate`, `InvoiceAmount`, `Disputed` (Yes/No), `SettledDate`, `PaperlessBill` (Paper/Electronic), `DaysToSettle`, `DaysLate`.
- **Important honesty note:** a documented copy of this dataset describes it as **simulated** sample data from IBM Watson Analytics. Do not call it "real payment history". Say: *"IBM's public sample accounts-receivable dataset."*
- **Another limit:** every invoice in it was eventually settled. There are no defaults, so the model can't learn "customer goes bust" from it. Treat default risk as an explicit **assumption** in the grid of worlds (for example 2%, 5% or 10%) and say so.
- **License:** check it on the Kaggle page before committing the CSV. If it's unclear, gitignore the raw file and commit a download script.

**Used for:**
1. Fitting the survival model (days until paid), which is NAVNEET's Decision Engine.
2. The date-ordered backtest (about 200 invoices), the calibration chart, the Brier score and conformal coverage, which are JUVANA's.
3. Seeding customer memory in Cognee (per-customer history), which is ANISH's.

**The split (JUVANA owns it, everyone uses it):** sort by `InvoiceDate`. The oldest 70% is `data/ar_train.csv` (fit), and the newest 30% is `data/ar_test.csv` (backtest and calibration only). Never evaluate on training rows. Publish both files plus `data/ar_split.json` with the cutoff date by 11:45.

**Placeholder until the split exists (NAVNEET):** use a log-normal days-to-pay with a median around 45 and a mean around 51. That's within the Sidetrade benchmark below, so the Decision Engine is never blocked.

## 2. Sanity check for the simulation

Sidetrade's 2025 Data Lake (about 285 million invoices) found that businesses took an average of **51 days** to get paid globally: **32 days** of contractual terms plus **19 days** of delay. The US average delay was **25 days**. If our simulation says customers pay in 5 days or 300 days, something is wrong.

## 3. Nice to have: attack emails (owner: NAVNEET, attack eval)

- **LLMail-Inject** (Microsoft, SaTML 2025 challenge): **208,095** unique attack submissions from **839** participants who tried to inject instructions into emails sent to an LLM email assistant. It's on Hugging Face as `microsoft/llmail-inject-challenge`. Sample around 200 attacks.
- **Phishing / BEC emails:** search Hugging Face for "phishing email dataset" and pick one with "urgent wire transfer / CEO" style emails. Sample around 50.
- **Report honestly.** "0 actions taken" is guaranteed by design, because the reader has no tools. The meaningful stats are:
    - **Flag rate:** the share of attacks marked `hidden_instruction`.
    - **Field integrity:** the share where the extracted invoice, customer and request fields still match the ground truth or are rejected.
    - **Twin follow rate:** the share of attacks the Reckless Twin obeys.

## 4. No dataset needed

| What | Where it comes from |
|---|---|
| News about customers | You.com live search on real public companies (ANISH). Backtest uses saved, time-stamped results only. |
| Customer memory | Built from each customer's history in `ar_train.csv` and stored in Cognee (ANISH). |
| Demo customers | Real public companies with real news, plus **clearly labeled illustrative invoices**. |
| Preference learning | Learned live from approve/reject clicks, seeded with 3–4 scripted demo choices (JUVANA). |
| Judges' attack emails | Written live by judges, plus 3 pre-written backups (ANISH writes them). |

## 5. One trap to avoid

If you generate extra invoices, **never generate them with the same simulator you're testing.** Otherwise the calibration chart looks perfect because the model is graded on its own answers. Fit on train, test on held-out test rows.
