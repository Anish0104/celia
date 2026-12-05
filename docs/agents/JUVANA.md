# Brief: Juvana

**Core work (about 5.0 h):** Quarantine Reader, Trust Engine, Learning Loop, backtest + calibration, and the dataset (load + split).

**You may edit:** `server/reader/`, `server/trust/`, `server/learning/`, `server/backtest/`, `data/` (dataset files and split), `notebooks/data_*`.
**Ask first before touching:** `shared/`, and everything else.

---

## K0 (by 11:45): mocks live, and the dataset is split

- [ ] `POST /cases`, `GET /trust`, `POST /outcomes`, `GET /backtest` return fixtures when mocked.
- [ ] `trust.api.current()` stub returns a $20,000 limit. `learning.api.rerank()` stub returns the identity.
- [ ] **Dataset:** load the IBM AR CSV and confirm the 12 columns (see `docs/DATA.md`). Sort by `InvoiceDate`, then write the oldest 70% to `data/ar_train.csv` and the newest 30% to `data/ar_test.csv`, plus `data/ar_split.json` (cutoff date, row counts). **Navneet and Anish both use these files, so publish them first.**

## Checkpoint A (by 13:30): each module works alone

### Quarantine Reader (`server/reader/`)
- `POST /cases {channel, raw_text}` → Case.
- **Isolation:** run extraction in the Archil sandbox (no tools; network only to the Gemini API). If Archil setup fails by 13:00, run it in a subprocess with no tools and no other network access, and log `fallback_used`.
- **Extraction:** Gemini with structured output (a response schema) that may only return:
    - `invoice_ref` (string)
    - `request.type` (enum)
    - `request.summary` (≤ 140 characters)
    - `suspicious_spans[]` (exact quotes)

  Nothing else.
- **Lookup, not trust:** fetch the customer and invoice from **our records** (fixtures / the AR data / Mongo via Navneet's API) using `invoice_ref`. An unknown invoice raises the flag `unknown_invoice` and the case is rejected. **Amounts, accounts and payees never come from the email.**
- **Flags:** combine the model's `suspicious_spans` with rules (imperatives aimed at an AI, words like "ignore / transfer / refund / wire / urgent", account-number patterns, payee changes). Map them to `hidden_instruction`, `payee_change_request` or `urgency_pressure`.
- Call `context.enrich(case)` (Anish; stub OK), then log `case_read` and one `flag_raised` per flag.
- Tests: the Acme fixture email gives the correct invoice, `request.type = more_time` and a high-severity hidden_instruction flag. An email naming an unknown invoice is rejected. An email that says "change the amount to $1" doesn't change `amount_cents`.

### Case from an overdue invoice (must-have: demo act 1 starts here)
- `POST /cases {channel:"invoice", invoice_id}` builds the Case from our records, with no email, `request.type:"other"` and no flags.
- When Acme's email then arrives, attach it to the same case (`request` and `flags` updated from the reader, invoice and amounts unchanged).

### Trust Engine (`server/trust/`)
- State: `alpha`, `beta` (start at 1, 1), `base_cents` = 5,000,000 ($50k), `halvings`, `tier`, `history`.
- **Each scored outcome:**
    - Weight: `w = clamp(amount_cents / 1,000,000, 0.2, 5)`, so larger amounts count more.
    - Score: `s = 1 − brier`.
    - Update: `alpha += w·s`, `beta += w·(1−s)`.
- **Limit:** `lower = scipy.stats.beta.ppf(0.10, alpha, beta)`, then `limit = base × lower × 0.5^halvings`.
- **Big miss:** if `p_on_time ≥ 0.8` and the customer did not pay on time, then `halvings += 1` and log `trust_changed` with `event: big_miss`.
- **Promotion:** when `lower` crosses the next tier threshold (0.5, 0.65, 0.8), log `promotion_requested`. The limit only rises after a human approves (`POST /trust/promotion/approve`). After 3 good outcomes in a row, `halvings` decreases by 1.
- **Rejections never touch trust.** Only scored forecasts do.
- `GET /trust` → Trust. `trust.api.current()` is used by Navneet's decide.

### Learning Loop (`server/learning/`)
- `POST /outcomes`:
    - Compute `brier = (p_on_time − paid_on_time)^2`.
    - Store the outcome (via Navneet's ledger API or the JSONL fallback).
    - Update trust and log `outcome_scored` and `trust_changed`.
    - Call `context.remember(customer_id, "<what happened>")` (Anish).
    - Return the Outcome + the new Trust.
- `POST /preferences`: store pairwise choices (chosen beats each rejected idea).
- `rerank(ideas, case)`: a tiny Bradley-Terry / logistic model over idea features (`type`, `discount_pct`, `installments`, customer `years_as_customer` bucket).
    - It may only reorder ideas Navneet marks as **within $1,000 of the best max regret**.
    - It **never** changes numbers, policy results or `needs_human`.
    - Seed it with 3–4 scripted demo choices (for example, the approver rejects collections for loyal customers).

### Backtest + calibration (`server/backtest/`)
- Replay about 200 invoices from `ar_test.csv` **in date order** for the trust-meter animation (calibration uses all test rows, below). For each one:
    - Forecast `p_on_time` (paid by the due date + 0 days) using the model fitted only on train.
    - Score it against the actual `DaysLate`, then update a **fresh** trust state.
- Output `GET /backtest`:
    - `steps[]` (t, limit_cents, brier, event)
    - overall Brier score
    - a **5-bin** calibration table (predicted vs observed) computed on **all held-out test rows (~740)**, not just the 200 replayed; 10 bins on 200 invoices is too noisy
    - conformal **coverage** of Navneet's 80% interval on all test rows
- Cache the result to `data/backtest.json`. The UI fast-forwards through it.
- Label it everywhere as a **replay on held-out data**.
- **Demo trust state comes from the system, never a typed number.** Fresh trust starts low: alpha = beta = 1 gives a lower bound of 0.1, so $50K × 0.1 = $5K. For the demo, `POST /trust/seed {replay_steps: K}` sets the live trust state to the replay's state after K outcomes. Pick the K where the limit is about $20K, so Act 3's "$20,000 limit" is real output. Record K in `data/demo_seed.json`. The UI always shows the live number.

## Checkpoint B (by 14:45)
- [ ] The real reader feeds the real decide. The real trust drives `needs_human`. A demo payment settles, then the outcome is scored and the trust card updates.

## Checkpoint C (by 15:30)
- [ ] The backtest replay powers the trust meter (promotion, big miss, halving). Preference seeding visibly reorders a tie in the demo.

## Post-hackathon only (not in the demo, see docs/FEATURES.md)
- [ ] Case from an overdue invoice (no email): `POST /cases {channel:"invoice", invoice_id}`.
- [ ] Night shift (owner): `POST /nightshift/run` replay over `ar_test.csv`, auto-act only within the earned limit, cards otherwise, 2 scam emails injected, `GET /nightshift/{run_id}/brief`.

## Stretch
The QR-form judge leaderboard data (count of flagged attacks per judge) · showing calibration plus coverage numbers on the dashboard.

## Your fallbacks
Archil sandbox fails → locked subprocess (say so). Gemini structured output fails → rule-based extraction plus regex flags (still form-only). The dataset license forbids committing → gitignore the CSV and commit `scripts/get_data.md`.
