# Proactive features: night shift, nudges, goals

These make Moneyverse feel like an agent that works around the clock, with the safety layer visible the whole time.
Pitch line: **"Personal agents have a security guard for the internet. Moneyverse is the security guard for money."**

**Status: post-hackathon ideas. They are NOT in the demo script (see docs/DEMO.md).** Only build one if the whole demo is done and rehearsed. Build them in this order and stop wherever the clock says:
**1. Nudges (cheapest) → 2. Night shift → 3. Goals (only if time remains).**
To make room, drop the old stretch goals first: voice Q&A, sound, judge leaderboard, OPA/Cedar.

All three reuse existing pieces (decide, trust, policy, signing, ledger, change stream, backtest data). They add **two shared shapes** (ApprovalCard and Brief), plus Goal for #3, and a few endpoints. Every new endpoint gets a fixture first, exactly like the core (mock-first rule).

---

## New shared shapes (add to `shared/contracts.py` + fixtures)

### ApprovalCard: anything that needs the human, shown as a card on the phone

```json
{"card_id": "card_12", "kind": "approve_intent", "created_at": "...",
 "title": "Acme Corp: 3 × $16,000 plan", "body": "Over my $20,000 limit, so I need you.",
 "case_id": "case_4471", "decision_id": "dec_9a1", "intent_id": "int_77c",
 "old_winner": null, "new_winner": null, "reason": null,
 "status": "open"}
```

- `kind`: `approve_intent` | `nudge` | `goal_conflict` | `promotion`
- `status`: `open` | `approved` | `rejected` | `expired`
- Approving a card that has an intent goes through the **normal Face ID signing**. Cards never bypass signing.

### Brief: the morning summary after a night-shift run

```json
{"run_id": "run_3", "period": {"from": "2025-01-01", "to": "2025-03-31"}, "label": "replay on held-out data",
 "cases_handled": 41, "auto_acted": 38, "recovered_cents": 31200000,
 "needs_you": ["card_21", "card_22", "card_23"],
 "blocked_scams": 2,
 "trust_changes": [{"t": "2025-02-10", "event": "promotion", "limit_cents": 3200000},
                   {"t": "2025-03-02", "event": "big_miss", "limit_cents": 1600000}],
 "highlights": ["Blocked a payee-change email pretending to be Globex", "Asked you about 3 cases over my limit"]}
```

### Goal (feature 3 only)

```json
{"goal_id": "goal_1", "target_cents": 50000000, "by_date": "2027-03-31",
 "constraints": ["no_collections_loyal", "no_discount_over_10"],
 "progress_cents": 21000000, "projected_cents": 46500000, "on_track": false,
 "conflicts": ["card_31"]}
```

---

## Feature 1: Proactive nudges (about 1 h total)

**What the judges see:** someone clicks "News arrives." Seconds later the CFO's phone shows:
*"Acme just announced layoffs. I'd switch them from the 3-month plan to the 10% discount now, before their cash dries up. Approve?"* The CFO approves with Face ID.

| Who | Task |
|---|---|
| **Anish** | `POST /context/news` (demo button): inserts a prepared, clearly labeled news item for a customer through `ledger.insert_news()`. On the phone: an approval-card list at `/cards` (poll every 2 s or use SSE), and a nudge card showing old plan → new plan + the reason (the news title and link). Approving creates an intent → normal Face ID flow. |
| **Navneet** | In the change-stream handler (already planned): re-run `decide()` for the customer's open case. **If the winner changes**, create an ApprovalCard with `kind:"nudge"`, `old_winner`, `new_winner` and `reason`, and log `nudge_created`. Endpoints: `GET /cards`, `POST /cards/{id}/reject`. |
| **Juvana** | Nothing new. Trust and policy already apply to the new plan. |

**Rule:** a nudge only *proposes*. It never changes a signed intent by itself.

---

## Feature 2: Night shift (about 1.5–2 h total)

**What the judges see:** press **"Run overnight."** The dashboard feed streams through dozens of real (held-out) invoices in fast-forward:
- small cases handled automatically within the earned limit
- big cases turned into approval cards
- 2 scam emails blocked
- the limit rising once and halving once

Then the CFO's phone shows the **morning brief**.

| Who | Task |
|---|---|
| **Juvana** (owner) | `POST /nightshift/run` starts a background run over invoices from `ar_test.csv` in date order (about 40–60), labeled **"replay on held-out data"**. For each one: build a Case from our records (no email needed; see the next row), call `decide(case, fast=True)`, check `trust.current()`. Then: **if the winner is allowed, nothing abstained, and the total ≤ limit**, record `intent_auto_approved` (actor `"agent"`, reason `"within earned limit"`, no passkey). **Otherwise**, create an `approve_intent` card. Score outcomes from the real `DaysLate` to update trust (this reuses the backtest logic). Insert 2 pre-written scam emails at fixed points (they go through the reader and get flagged). At the end, write the Brief. Endpoints: `POST /nightshift/run → {run_id}`, `GET /nightshift/{run_id}/brief → Brief`. |
| **Juvana** | **Case from an overdue invoice (no email):** `POST /cases {channel:"invoice", invoice_id}` builds the Case straight from our records, with `request.type:"other"` and no flags. Also used if no email arrives during the demo. *(Adds `"invoice"` to `source.channel`.)* |
| **Navneet** | Add `fast=True` to `decide()`: 200 futures × the same 18 worlds, under 300 ms per case. Same outputs, with `n_futures` showing 200. |
| **Anish** | Dashboard **night-shift feed** (SSE `/events/stream`): one row per case, colored for auto / needs you / blocked. A big **"Run overnight"** button. Phone **`/brief`** page: the Brief rendered as a morning summary, with the `needs_you` cards linking to `/cards`. |

**Honesty rules:**
- Label it a replay everywhere.
- Auto-acting is only allowed under the earned limit, with policy passed and no abstain. That's the whole point, so show the rule on screen.

---

## Feature 3: Goals (about 2 h; only if 1 and 2 are done)

**What the judges see:** the CFO sets *"Collect $500k by March 31 without losing any 5-year customer."* A progress ring shows collected vs projected. When the only way to hit the goal would break a rule (for example collections on a loyal customer), the agent asks instead of acting: *"I'm $35k short of your goal. The only way to close it is collections on Globex (a 7-year customer), which your rules forbid. Lower the goal or allow an exception?"*

| Who | Task |
|---|---|
| **Navneet** (owner) | `POST /goals` and `GET /goals/current`. Progress = recovered so far + expected recovery from open plans (sum of the winners' `recovered_mean_cents`). Planner: for each open case, among **allowed** ideas, pick the one that maximizes expected recovery while staying within $1,000 of the least-regret idea's max regret, so goals never override safety. If projected < target and a disallowed idea would close the gap, create a `goal_conflict` card (never act). |
| **Anish** | A goal-setting form on the phone and a progress ring on the dashboard. `goal_conflict` cards appear in `/cards`. |
| **Juvana** | Nothing new. |

**Rule:** a goal can only **reorder** allowed ideas within the regret tolerance. It can never change the rules, the limit or the signing.

---

## New endpoints (add to the API table, fixture first)

| Method + path | Owner | Returns | Fixture |
|---|---|---|---|
| `POST /context/news` | Anish | `{"ok":true,"news_id"}` | none |
| `GET /cards` | Navneet | `[ApprovalCard]` | `cards.json` |
| `POST /cards/{id}/reject` | Navneet | ApprovalCard | none |
| `POST /nightshift/run` | Juvana | `{"run_id"}` | `nightshift_run.json` |
| `GET /nightshift/{run_id}/brief` | Juvana | Brief | `brief.json` |
| `POST /goals` / `GET /goals/current` | Navneet | Goal | `goal.json` |

New event types: `nudge_created`, `intent_auto_approved`, `card_created`, `card_rejected`, `goal_set`, `goal_conflict`, `nightshift_started`, `nightshift_finished`.

## Demo placement

- **Night shift** replaces the plain backtest in act 5 ("Earn"). Run it, then show the brief on the phone.
- **Nudge** goes right after act 3: "News arrives" → the phone buzzes → approve the switch.
- **Goals,** if built: a 10-second moment just before the close.
