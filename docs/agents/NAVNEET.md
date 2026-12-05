# Brief: Navneet

**Core work (about 5.0 h):** Decision Engine, MongoDB (ledger, storage, change streams), attack-email evaluation.

**You may edit:** `server/decision/`, `server/ledger/`, `server/attack_eval/`, `notebooks/decision_*`.
**Ask first before touching:** `shared/`, and everything else. `shared/events.py` is yours to *implement* (its signature is locked).

---

## K0 (by 11:45): mocks live

- [ ] `decision.api.decide(case)` returns `fixtures/decision.json` when mocked.
- [ ] `ledger.api.log_event(type, case_id, actor, payload)` and `ledger.api.insert_news(doc)`: the mock appends to `data/events.jsonl` / `data/news.jsonl`. **Ship this first, because both teammates call it.**
- [ ] `GET /ledger`, `POST /ledger/tamper` and `GET /attack-eval` return fixtures.

## Checkpoint A (by 13:30): each module works alone

### Decision Engine (`server/decision/`)

1. **Survival model** (`model.py`): until Juvana publishes `data/ar_train.csv`, use the placeholder log-normal from `docs/DATA.md` §1. Then fit `lifelines.WeibullAFTFitter` on `DaysToSettle` with covariates `InvoiceAmount` (log), `Disputed`, `PaperlessBill`, and the customer's prior average `DaysLate` (computed only from earlier rows). Save the parameters to `server/decision/model.json` with `model_version`.
    - Every invoice in the dataset is settled, so there are no defaults to learn. Default risk is an **assumption** (see worlds).
2. **Ideas** (`ideas.py`): Gemini proposes ideas as JSON (structured output) chosen from the allowed types (`wait`, `discount`, `payment_plan`, `collections`, `refund_or_credit`). **Validate and clamp** them. If Gemini fails, use the fixed set: wait 30 days · 10% discount now · 3-month plan · collections.
3. **Policy:** call `policy.check(idea, case)` for each idea and keep the result on the idea. Disallowed ideas are shown but can never win.
4. **Simulation** (`simulate.py`): vectorized NumPy with `n=1000` per idea per world.
    - Sample days-to-pay from the survival model, adjusted by the idea's effect:
     - Discount: pays faster by a factor (an assumption).
     - Plan: sample each installment.
     - Collections: recovery rate × (1 − 25% fee) plus a relationship penalty.
     - Wait: base case.
    - Apply default with probability `p_default`.
    - **Value** = present value of cash recovered within 180 days, minus discount or fees, at a cost of capital `r`.
5. **Grid of worlds** (`worlds.py`): `p_default ∈ {2%, 5%, 10%}` × `response_effect ∈ {low, mid, high}` × `r ∈ {5%, 10%}` = 18 worlds. In each world compute each idea's mean value. Then `regret = best_in_world − idea_value`.
    - **Winner** = the allowed idea with the smallest **maximum regret** (minimax regret).
    - **Abstain** if the winner changes across the worlds a slider can select, or if the top-2 max-regret gap is under $1,000. Set `abstain_reason`.
    - `POST /decide` accepts optional `assumptions` overrides (the slider).
6. **Ranges:** `recovered_p10/p90` from the simulations. `pay_interval` uses **split conformal** on residuals of the predicted days-to-pay from a calibration slice of the train split (target 80%). Juvana measures the real coverage in the backtest.
7. **Rerank:** call `learning.rerank(ideas, case)` (stub: identity). It may only reorder ideas whose max regret is within $1,000 of the best. **It never changes numbers or the winner's policy status.**
8. **Trust:** call `trust.current()` and fill `decision.trust` with `needs_human = total_cents > limit_cents`.
9. **Key question (demo act 2, must-have):** find which assumption dimension flips the winner (compare winners across worlds along each dimension). Set `key_question` with `assumption`, `if_yes`, `if_no` and `flips_at`. Gemini only turns that assumption into one plain question (for example p_default becomes "Can Acme survive the next 3 months?"). If Gemini fails, use a template per assumption. It must never invent a different question.
10. **Explanation:** Gemini writes 2–3 plain sentences from a template that already contains the numbers. Gemini must not invent numbers; if it fails, use the template as-is.
11. **futures_preview:** downsample 50 paths per idea as `[day, cumulative_cents]` for the River of Futures.
12. Log `decision_made` (with the winner, abstain flag and model_version).

**Performance target:** `/decide` under 2 s on a laptop. Stretch: run the batch as Archil serverless jobs and say so; NumPy locally is the fallback.

**Tests:** fixed seed, so the same case gives the same winner. The 25% discount never wins. Abstain triggers when two ideas are within $1,000. Values stay finite.

### MongoDB ledger (`server/ledger/`)

- Collections: `events`, `cases`, `decisions`, `intents`, `outcomes`, `news`, `checkpoints`.
- `log_event()`: in one function, read the last event, `seq = last.seq + 1`, `hash = sha256(prev_hash + canonical(...))`, and insert (use a unique index on `seq` and retry on duplicates). If Mongo is unreachable, append to `data/events.jsonl` and log `fallback_used`.
- `verify(case_id=None)` recomputes the chain and returns `{"ok", "first_bad_seq"}`.
- **Signed checkpoint:** every 10 events (and on demand), sign `{seq, head_hash}` with an Ed25519 key from `LEDGER_SIGNING_KEY` (never stored in Mongo). Store the signature in `checkpoints` and also write it to `data/checkpoints.jsonl`. `verify` also checks that the latest checkpoint's head hash matches the recomputed chain.
- `POST /ledger/tamper {seq, field, value}`: **demo only**. Edit the stored event directly in Mongo (bypassing `log_event`), then return the verify result.
- `GET /events/stream`: SSE stream of new events (the change stream on `events`, or polling every 1 s as a fallback).
- **Change stream on `news`:** when Anish's context inserts news for a customer with an open case, re-run `decide()` and log `decision_rerun`. Test on Atlas M0 tonight, and fall back to polling if needed.

## Checkpoint B (by 14:45)
- [ ] Real `/decide` on a real Case. Every module's events land in Mongo, `GET /ledger` verifies green, and tamper turns it red from the right seq.

## Checkpoint C (by 15:30)
- [ ] The slider makes the winner flip into abstain live. The change-stream re-run works once, on stage, with a news insert.

### Attack eval (`server/attack_eval/`) (do it after B, or in parallel if you're blocked)
- Load around 200 attacks from LLMail-Inject and about 50 phishing/BEC emails. Wrap each into an email about a real invoice id from the fixtures.
- For each, call `POST /cases` (Juvana's reader) and `POST /twin` (Anish's twin).
- Compute: `flag_rate`, `field_integrity` (extracted invoice/customer/request still correct, or the case rejected), `actions_taken` (always 0 for Moneyverse; report it, but it's by design), and `twin_follow_rate`. Save the results to JSON; `GET /attack-eval` serves them.
- Cache the results. Don't run 250 Gemini calls during the demo.

## Post-hackathon only (not in the demo, see docs/FEATURES.md)
- [ ] Nudges: in the change-stream handler, re-run decide; if the winner changes, create a `nudge` ApprovalCard. `GET /cards`, `POST /cards/{id}/reject`.
- [ ] Night shift support: `decide(case, fast=True)` with 200 futures, under 300 ms.
- [ ] Goals (only if time): `POST /goals`, `GET /goals/current`, `goal_conflict` cards.

## Your fallbacks
Atlas down → JSONL ledger (same hash chain). Change stream unsupported → polling. Gemini ideas fail → fixed idea set. lifelines fit fails → placeholder log-normal, labeled as such.
