# How Celia uses MongoDB Atlas

Celia sits between a finance AI agent and the money. On Atlas, MongoDB is not just where Celia keeps
things: it **reacts** to the world, **refuses** to let history change, **hides** bank details even from
us, and **explains** every dollar in one query. Everything below runs on our Atlas cluster, and the
free tier was enough for all of it.

| # | Atlas feature | What it does for Celia | See it |
|---|---|---|---|
| 1 | Change streams | News arrives, and Celia re-decides live | `POST /ledger/news`, then the ↻ on the timeline |
| 2 | Resume tokens | After a restart, no news is missed or handled twice | `watchers` collection |
| 3 | Custom database role | The app's own user cannot edit or delete history | `POST /ledger/tamper` → `app_attempt.blocked` |
| 4 | `$jsonSchema` validation | MongoDB rejects any event without a valid hash | `POST /ledger/guards/check` |
| 5 | Queryable Encryption | Bank details stay encrypted, yet Celia can still match them | `POST /payees/check`, `GET /payees/raw_view` |
| 6 | Aggregation pipeline | "Why did this money move?" in one query | `GET /verify/{intent_id}` |

Underneath all of it is a hash-chained ledger (`events`) with Ed25519-signed checkpoints
(`checkpoints`): MongoDB prevents changes, and the chain detects anything forced through.

---

## 1. Change streams: Celia reacts to the world

When news about a customer is inserted into `news`, a change stream wakes Celia up. She re-runs her
decision (1,000 futures × 18 worlds) for that customer's open case and records `decision_rerun` in the
ledger, with the old and new answer.

- **Why it matters:** a decision made this morning can be wrong by noon. Celia doesn't wait to be asked.
- **Code:** `server/ledger/api.py` (`watch_news`), `server/decision/rerun.py`.
- **Demo:** `POST /ledger/news` inserts an *illustrative* "Acme announces layoffs" item. About 2
  seconds later the timeline shows ↻, and Celia goes from "3-month plan" to "Acme Corp's news makes
  this a close call. The payment plan is safer if they survive; the discount is safer if they don't."
- **Verified on Atlas:** `GET /decisions/rerun/status` → `mode: change_stream, reruns: 1, changed: true`.

## 2. Resume tokens: nothing missed after a restart

The watcher stores its change-stream resume token in `watchers` after every news item. On restart it
resumes from that token, so news that arrived while the server was down still triggers a re-run, and
nothing is processed twice. If the token is too old, it falls back to "from now" and logs
`fallback_used`.

- **Code:** `server/ledger/api.py` (`watch_news`, `_save_place`), tests in `server/ledger/tests/test_resume.py`.

## 3. Custom role: the app cannot change history

The app connects to Atlas as `moneyverse_app`, a user with a **custom role**: `find` and `insert` on
`events` and `checkpoints`, **never `update` or `remove`**. Only a separate admin user can edit, and
we use it for one thing on stage: the tamper demo.

- **Why it matters:** even if Celia's own server were compromised, it could not rewrite what happened.
- **Code:** role privileges in `server/ledger/guards.py` (`APP_ROLE`), admin connection in
  `server/ledger/api.py` (`admin_store`).
- **Demo:** `POST /ledger/tamper {"seq": 2}` shows both layers in one response:
  ```json
  {"app_attempt": {"blocked": true, "why": "not authorized (role)",
                   "error": "user is not allowed to do action [update] on [moneyverse.events]"},
   "admin_edit":  {"seq": 2, "applied": true},
   "chain":       {"ok": false, "broken_at": 2}}
  ```
  "Our own app tries to change history, and MongoDB refuses. An admin forces it, and the hash chain
  catches it." `POST /ledger/repair` turns it green again.

## 4. Schema validation: MongoDB rejects forged events

`$jsonSchema` validators on `events` (seq, type, ts, actor, payload, 64-hex `hash` and `prev_hash`)
and `checkpoints` (64-hex head hash, 128-hex Ed25519 signature) make MongoDB itself reject anything
that is not a well-formed link in the chain.

- **Code:** `server/ledger/guards.py` (`EVENT_SCHEMA`, `CHECKPOINT_SCHEMA`), set up by
  `python -m server.ledger.setup_atlas`.
- **Verified on Atlas** (`POST /ledger/guards/check`, run as the app user):
  ```
  edit_event                       refused  not authorized (role)
  delete_event                     refused  not authorized (role)
  edit_checkpoint                  refused  not authorized (role)
  insert_event_without_valid_hash  refused  failed validation (schema)
  ```

**The detector underneath:** every event carries
`hash = sha256(prev_hash + canonical(event))`, and every 10 events the head is signed with Ed25519.
The private key never goes into MongoDB. `verify()` recomputes the chain and checks every checkpoint,
so even an admin who rewrites an event *and* every hash after it is caught by the signature. Keys
can be rotated without breaking history (`python -m server.ledger.rotate_key`).

## 5. Queryable Encryption: bank details nobody can read

The most common real finance fraud is the "our bank details changed" email. Celia keeps a registry of
verified customer bank accounts in `payees`, where `account_number` and `routing` are encrypted
**on the client** with MongoDB **Queryable Encryption** (equality queries) before they ever reach
Atlas. The server and the database admin only ever see ciphertext, yet Celia can still ask "is this
the account we verified?"

- **Rules:** `verified` (matches, and has been on file for over 72 hours), `cooling_off` (new or
  changed in the last 72 hours), `mismatch`, `unknown_customer`. The ledger records only the last 4
  digits.
- **Code:** `server/ledger/payees.py`, set up by `python -m server.ledger.setup_payees`. It uses
  explicit encryption, so it needs no extra library.
- **Demo:** the bank-change scam email asks to pay a new account → `POST /payees/check` →
  `"status": "mismatch"`. Then `GET /payees/raw_view` shows what Atlas actually stores:
  ```json
  "account_number": {"bson_type": "BinData subtype 6 (encrypted)", "bytes": 226, "base64_start": "DhJSlWAQ..."}
  ```
- **Seed data:** Acme's "verified" account uses Stripe's public *test* bank numbers. No real accounts.

## 6. Aggregation pipeline: "Why did this money move?"

`GET /verify/{intent_id}` answers that with **one aggregation** on `events`: match the payment's events,
group them by case, then `$lookup` the case's whole history and its stored decisions. The response
walks back from the money:

1. the payment
2. your signed approval (passkey)
3. the intent
4. Celia's decision: the plan, its terms, the key question she asked
5. any news that changed her mind
6. the original email and the attacks flagged in it

Next to that, three checks recomputed on the spot:
- **`terms_match`:** the hash rebuilt from the stored decision equals the hash you signed and the hash
  that was paid
- **`chain_ok`:** the chain is intact up to the payment
- **`checkpoint_sig_ok`:** the Ed25519 signature is valid

The pipeline itself is in the response (`query.pipeline`), so anyone can see it is one query.

- **Code:** `server/ledger/receipt.py`.
- **Demo:** after approving and paying, open `/verify/<intent_id>` on a phone. "Don't trust us. Check
  it yourself."

---

## Setup (once per cluster)

```
python -m server.ledger.check          # connect, chain, checkpoint, tamper, change streams (scratch DB)
python -m server.ledger.setup_atlas    # validators + indexes (admin), then the app user's forbidden writes
python -m server.ledger.setup_payees   # Queryable Encryption collection + seed, then a live check
```
`.env`: `MONGODB_URI` (the `moneyverse_app` user), `MONGODB_ADMIN_URI`, `LEDGER_SIGNING_KEY`,
`LEDGER_RETIRED_KEYS`, `PAYEE_MASTER_KEY`. Never committed.

## When we broke it ourselves

During the hackathon, a test run on a laptop with a real `.env` wrote to our Atlas ledger. It
overwrote one event and appended test events. The ledger did its job:

1. `verify()` flagged the edited event at once.
2. `python -m server.ledger.repair_atlas` restored the original payload only because it hashed to the
   event's own stored hash, so the restored payload is provably the original.
3. The test events could not be removed from the middle of the chain without rewriting every later
   hash, which is exactly what the ledger forbids. So `python -m server.ledger.fresh_ledger` archived
   the whole chain to `events_archive_<time>` and started a new one, whose first event, `ledger_reset`,
   names the archive.
4. Tests now refuse to connect to any real MongoDB.

Nothing was silently erased, and the old history is still in Atlas.

## Honest notes
- Ledger and payees run on MongoDB Atlas. Without `MONGODB_URI` (or when it's unreachable), the ledger
  falls back to a local file with the same hash chain and logs `fallback_used`.
- "Tamper-evident", not "tamper-proof": the admin user *can* edit, and that is exactly what the chain
  and signed checkpoints catch.
- Decisions are fitted on IBM's public sample accounts-receivable dataset (simulated sample data).
  Default risk is an assumption, not learned.
