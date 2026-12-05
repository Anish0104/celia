"""ledger module. Owner: Navneet.

Tamper-evident ledger: every event is hash-chained, and every CHECKPOINT_EVERY events the head hash
is signed with an Ed25519 key that never enters the database. Storage is MongoDB Atlas when
MONGODB_URI is set and reachable, else JSONL files with the same chain (fallback_used is logged).

Signatures of log_event / insert_news are LOCKED (shared/events.py). log_event never raises:
teammates call it on every state change.
"""
import json
import os
import sys
import threading
import time
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Optional

from shared import fixtures
from shared.config import mocked
from server.ledger import chain, keys
from server.ledger.store import DuplicateSeq, JsonlStore, MongoStore, append_jsonl

DATA = Path(__file__).resolve().parents[2] / "data"  # mock files (MOCK_LEDGER=1)
CHECKPOINT_EVERY = 10
ACTOR = "ledger"

_store = None
_store_lock = threading.Lock()
_write_lock = threading.RLock()
_pending_fallback: Optional[dict] = None
_tamper_backup: dict[int, dict] = {}
_admin = None


def _now() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def _append(name: str, obj: dict) -> None:
    DATA.mkdir(exist_ok=True)
    with open(DATA / name, "a") as f:
        f.write(json.dumps(obj) + "\n")


# ---------- storage selection

def store():
    """MongoDB if configured and reachable, else JSONL. Chosen once per process."""
    global _store, _pending_fallback
    with _store_lock:
        if _store is None:
            uri = os.getenv("MONGODB_URI", "").strip()
            if uri:
                try:
                    _store = MongoStore(uri)
                except Exception as e:  # noqa: BLE001 - Atlas down, bad URI, no network
                    _store = JsonlStore()
                    _pending_fallback = {"component": "mongodb", "reason": f"{type(e).__name__}: {e}"[:300]}
            else:
                _store = JsonlStore()
                _pending_fallback = {"component": "mongodb", "reason": "MONGODB_URI not set"}
        return _store


def reset_store(new=None, admin=None) -> None:
    """Tests and scripts: forget the chosen store (or force one, and optionally an admin store)."""
    global _store, _pending_fallback, _admin
    with _store_lock:
        _store, _pending_fallback, _admin = new, None, admin
    _tamper_backup.clear()


def backend() -> str:
    return store().name


def admin_store():
    """The admin connection (MONGODB_ADMIN_URI) for the tamper demo and repair: the app's own user
    cannot edit history. Falls back to the app store when no admin URI is set (or on JSONL)."""
    global _admin
    s = store()
    if _admin is not None:
        return _admin
    uri = os.getenv("MONGODB_ADMIN_URI", "").strip()
    if s.name != "mongodb" or not uri:
        return s
    if _admin is None:
        try:
            _admin = MongoStore(uri)
        except Exception:  # noqa: BLE001
            return s
    return _admin


def guards() -> dict:
    """Is history protected by MongoDB itself? Runs the forbidden writes as the app user."""
    from server.ledger import guards as G
    s = store()
    if s.name != "mongodb":
        return {"backend": s.name, "all_refused": False, "note": "the append-only role needs MongoDB"}
    a = admin_store()
    out = G.probe(s.db, a.db if a is not s else None)
    out["backend"] = "mongodb"
    out["separate_admin_user"] = a is not s
    return out


def _switch_to_jsonl(reason: str) -> None:
    global _store, _pending_fallback
    with _store_lock:
        _store = JsonlStore()
        _pending_fallback = {"component": "mongodb", "reason": reason[:300]}


def _flush_fallback() -> None:
    global _pending_fallback
    info, _pending_fallback = _pending_fallback, None
    if info:
        _log("fallback_used", None, ACTOR, {**info, "fallback_used": True, "now_using": "jsonl"})


# ---------- writing

def _log(type: str, case_id: Optional[str], actor: str, payload: dict) -> dict:
    payload = chain.clean(payload or {})
    for _ in range(8):
        s = store()
        with _write_lock:
            try:
                last = s.last()
                e = {"seq": (last["seq"] + 1) if last else 1,
                     "event_id": f"evt_{uuid.uuid4().hex[:12]}",
                     "ts": _now(), "type": str(type), "case_id": case_id, "actor": str(actor),
                     "payload": payload, "prev_hash": last["hash"] if last else chain.GENESIS}
                e["hash"] = chain.event_hash(e["prev_hash"], e)
                s.append(e)
                return e
            except DuplicateSeq:
                continue  # another writer took this seq: re-read the head and retry
            except Exception as ex:  # noqa: BLE001
                if s.name == "jsonl":
                    raise
                _switch_to_jsonl(f"{ex.__class__.__name__}: {ex}")
    raise RuntimeError("could not append to the ledger after retries")


def log_event(type: str, case_id: Optional[str], actor: str, payload: dict) -> dict:
    if mocked("ledger"):
        e = {"ts": _now(), "type": type, "case_id": case_id, "actor": actor, "payload": payload,
             "mock": True, "t": time.time()}
        _append("events.jsonl", e)
        return e
    try:
        store()
        _flush_fallback()
        e = _log(type, case_id, actor, payload)
        if e["seq"] % CHECKPOINT_EVERY == 0 and type != "ledger_checkpoint":
            checkpoint()
        _flush_fallback()  # a Mongo failure during this write
        return e
    except Exception as ex:  # noqa: BLE001 - never break the caller
        e = {"ts": _now(), "type": type, "case_id": case_id, "actor": actor, "payload": payload,
             "fallback_used": f"ledger write failed: {ex.__class__.__name__}: {ex}"[:300]}
        try:
            append_jsonl("events_unchained.jsonl", chain.clean(e))
        except Exception:  # noqa: BLE001
            pass
        return e


def insert_news(doc: dict) -> None:
    if mocked("ledger"):
        _append("news.jsonl", doc)
        return None
    try:
        store().insert_news(chain.clean({**doc, "inserted_at": _now()}))
    except Exception as ex:  # noqa: BLE001
        _switch_to_jsonl(f"{ex.__class__.__name__}: {ex}")
        store().insert_news(chain.clean({**doc, "inserted_at": _now()}))
        _flush_fallback()
    return None


def save_doc(collection: str, key: str, doc: dict) -> None:
    """Store a document (decisions, ...) in MongoDB, or a JSON file when Mongo is unavailable."""
    doc = chain.clean(doc)
    try:
        store().put_doc(collection, key, doc)
    except Exception as ex:  # noqa: BLE001
        _switch_to_jsonl(f"{ex.__class__.__name__}: {ex}")
        store().put_doc(collection, key, doc)
        _flush_fallback()


def load_doc(collection: str, key: str) -> Optional[dict]:
    try:
        return store().get_doc(collection, key)
    except Exception:  # noqa: BLE001
        return None


def news_for(customer_id: Optional[str]) -> list[dict]:
    """Stored news for one customer (oldest first). Empty if none or the store is unavailable."""
    if not customer_id:
        return []
    try:
        return [d for d in store().news() if d.get("customer_id") == customer_id]
    except Exception:  # noqa: BLE001
        return []


WATCHERS = "watchers"  # where the news watcher keeps its place (resume token / processed news)


def _news_key(doc: dict) -> str:
    return f"{doc.get('url') or ''}|{doc.get('title') or ''}|{doc.get('inserted_at') or ''}"


def _load_place(name: str) -> dict:
    try:
        return store().get_doc(WATCHERS, name) or {}
    except Exception:  # noqa: BLE001 - no permission yet (role row missing): start from now
        return {}


def _save_place(name: str, place: dict) -> bool:
    try:
        store().put_doc(WATCHERS, name, chain.clean({**place, "saved_at": _now()}))
        return True
    except Exception:  # noqa: BLE001
        return False


def watch_news(callback, stop: threading.Event, poll_seconds: float = 1.0, name: str = "news") -> str:
    """Call callback(doc) for each news document inserted, until `stop` is set. Keeps its place in the
    `watchers` collection, so after a restart it continues where it stopped (nothing missed):
    MongoDB: a change stream on `news` resumed from the saved resume token.
    Otherwise (or if the stream fails): polling, resumed from the saved set of processed news.
    Returns how it watched ("change_stream" or "polling")."""
    s = store()
    if s.name == "mongodb":
        place = _load_place(name)
        token = place.get("resume_token")
        pipeline = [{"$match": {"operationType": "insert"}}]
        try:
            try:
                cs = s.db.news.watch(pipeline, max_await_time_ms=1000, resume_after=token) if token \
                    else s.db.news.watch(pipeline, max_await_time_ms=1000)
            except Exception as e:  # noqa: BLE001 - token too old (oplog rolled over): start from now
                if not token:
                    raise
                _log("fallback_used", None, ACTOR, {"component": "news_resume_token", "fallback_used": True,
                                                    "reason": f"{e.__class__.__name__}: {e}"[:300],
                                                    "now_using": "change stream from now"})
                cs = s.db.news.watch(pipeline, max_await_time_ms=1000)
            with cs:
                if not token:  # remember where "now" is, so a restart before any news still resumes
                    _save_place(name, {"resume_token": cs.resume_token, "mode": "change_stream"})
                while not stop.is_set():
                    change = cs.try_next()
                    if change is None:
                        continue
                    doc = dict(change.get("fullDocument") or {})
                    doc.pop("_id", None)
                    callback(doc)
                    _save_place(name, {"resume_token": cs.resume_token, "mode": "change_stream"})
            return "change_stream"
        except Exception as e:  # noqa: BLE001 - M0 without change streams, network blips
            _log("fallback_used", None, ACTOR, {"component": "news_change_stream", "fallback_used": True,
                                                "reason": f"{e.__class__.__name__}: {e}"[:300],
                                                "now_using": "polling"})
    place = _load_place(name)
    order = list(place.get("processed") or [])
    if not order:  # first run: start from now
        order = [_news_key(d) for d in store().news()]
        _save_place(name, {"processed": order[-500:], "mode": "polling"})
    done = set(order)
    while not stop.wait(poll_seconds):
        new = [d for d in store().news() if _news_key(d) not in done]
        for doc in new:
            callback(doc)
            done.add(_news_key(doc))
            order.append(_news_key(doc))
        if new:
            _save_place(name, {"processed": order[-500:], "mode": "polling"})
    return "polling"


def demo_reset(clear: tuple[str, ...] = ()) -> dict:
    """DEMO ONLY: remove illustrative news, clear the given document collections, undo tamper.
    The hash chain itself is never deleted (tamper-evident ledger)."""
    if mocked("ledger"):
        return {"ok": True, "mock": True}
    s = store()
    out = {"ok": True, "illustrative_news_removed": s.delete_news("illustrative"),
           "cleared": {c: s.clear_docs(c) for c in clear}}
    out["ledger_restored"] = repair()["restored"] if _tamper_backup else []
    try:
        out["payees_reseeded"] = payees_reseed()
    except Exception as e:  # noqa: BLE001 - registry not set up yet
        out["payees_reseeded"] = f"skipped: {type(e).__name__}"
    return out


# ---------- encrypted payee registry (payees.py)

_payee_regs: dict = {}


def payee_registry(admin: bool = False):
    """App registry (reads) or admin registry (seed / register). Encrypted on MongoDB, keyed hashes
    locally. None when there is no PAYEE_MASTER_KEY on MongoDB (run setup_payees)."""
    from server.ledger import payees as P
    s = store()
    if s.name == "mongodb":
        key = P.master_key()
        if key is None:
            return None
        uri = (os.getenv("MONGODB_ADMIN_URI") if admin else None) or os.getenv("MONGODB_URI", "")
        k = ("admin" if admin else "app", uri)
        if k not in _payee_regs:
            _payee_regs[k] = P.MongoRegistry(uri.strip(), key)
        return _payee_regs[k]
    from server.ledger.store import state_dir
    kf = state_dir() / "payee_dev_key"
    if not kf.exists():
        kf.write_bytes(os.urandom(96))
    key = P.master_key() or kf.read_bytes()
    reg = P.LocalRegistry(key, state_dir() / "payees.json")
    if reg.record(P.SEED[0]["customer_id"]) is None:
        P.seed(reg)
    return reg


def payee_check(customer_id: str, account_number: str, routing: str, payee_name: Optional[str] = None) -> dict:
    """Is this the bank account we verified for this customer? Logs payee_check (last 4 digits only)."""
    from server.ledger import payees as P
    reg = payee_registry()
    if reg is None:
        raise RuntimeError("payee registry not set up: run python -m server.ledger.setup_payees")
    record = reg.record(customer_id)
    matched = bool(record) and reg.matches(customer_id, account_number, routing)
    out = {**P.status_for(record, matched), "customer_id": customer_id, "mode": reg.mode,
           "account_last4": P.last4(account_number),
           "on_file": {"payee_name": record.get("payee_name"), "account_last4": record.get("account_last4"),
                       "verified_at": record.get("verified_at"), "changed_at": record.get("changed_at")}
           if record else None}
    log_event("payee_check", None, ACTOR, {"customer_id": customer_id, "status": out["status"],
                                           "match": out["match"], "account_last4": out["account_last4"],
                                           "payee_name": payee_name, "mode": reg.mode,
                                           "cooling_off_until": out["cooling_off_until"]})
    return out


def payee_register(customer_id: str, payee_name: str, account_number: str, routing: str) -> dict:
    """DEMO: record a new or changed account (admin). It starts a 72-hour cooling-off period."""
    from server.ledger import payees as P
    reg = payee_registry(admin=True)
    if reg is None:
        raise RuntimeError("payee registry not set up: run python -m server.ledger.setup_payees")
    reg.put(customer_id, payee_name, account_number, routing, P._now(), None, "demo change")
    log_event("payee_changed", None, ACTOR, {"customer_id": customer_id, "account_last4": P.last4(account_number),
                                             "cooling_off_hours": P.COOLING_OFF_HOURS})
    return {"ok": True, "customer_id": customer_id, "account_last4": P.last4(account_number),
            "status": "cooling_off"}


def payees_raw() -> dict:
    reg = payee_registry()
    if reg is None:
        raise RuntimeError("payee registry not set up: run python -m server.ledger.setup_payees")
    return {"mode": reg.mode, "collection": "payees", "documents": reg.raw(),
            "note": "read straight from the database without the encryption key"
            if reg.mode != "local_hmac" else "local mode: keyed hashes (no MongoDB)"}


def payees_reseed() -> int:
    from server.ledger import payees as P
    reg = payee_registry(admin=True)
    return P.seed(reg) if reg is not None else 0


def verify_payment(intent_id: str) -> Optional[dict]:
    """GET /verify/{intent_id}: why this money moved, and the checks (see receipt.py)."""
    from server.ledger import receipt
    return receipt.receipt(sys.modules[__name__], intent_id)


# ---------- checkpoints

def checkpoint() -> Optional[dict]:
    """Sign {seq, head_hash} of the current head. Stored in `checkpoints` and data/checkpoints.jsonl."""
    s = store()
    head = s.last()
    if head is None:
        return None
    cp = {"seq": head["seq"], "head_hash": head["hash"], "ts": _now(), **keys.sign(head["seq"], head["hash"])}
    s.add_checkpoint(cp)
    _log("ledger_checkpoint", None, ACTOR,
         {"seq": cp["seq"], "head_hash": cp["head_hash"], "signature": cp["signature"],
          "public_key": cp["public_key"]})
    return cp


# ---------- verifying

def verify(case_id: Optional[str] = None) -> dict:
    """Recompute the whole chain (it is global, so case_id does not narrow the check), then check every
    signed checkpoint: signed by our key, and its head hash still matches the stored chain."""
    s = store()
    events = s.events()
    out = chain.verify_chain(events)
    by_seq = {e["seq"]: e for e in events}
    prev_cp_seq, n_cp = 0, 0
    for cp in s.checkpoints():
        n_cp += 1
        stored = by_seq.get(cp.get("seq"))
        problem = None
        if not keys.verify_signature(cp):
            problem = "checkpoint_signature_invalid"
        elif stored is None or stored.get("hash") != cp.get("head_hash"):
            problem = "checkpoint_head_mismatch"
        if problem:
            bad = prev_cp_seq + 1  # the rewrite happened somewhere in (previous checkpoint, this one]
            if out["ok"] or bad < out["first_bad_seq"]:
                out = {"ok": False, "first_bad_seq": bad, "reason": problem}
            break
        prev_cp_seq = cp["seq"]
    out["n_events"] = len(events)
    out["checkpoints_checked"] = n_cp
    return out


def latest_checkpoint() -> Optional[dict]:
    cps = store().checkpoints()
    if not cps:
        return None
    cp = dict(cps[-1])
    stored = store().get(cp["seq"])
    cp["ok"] = keys.verify_signature(cp) and stored is not None and stored.get("hash") == cp["head_hash"]
    return cp


def get_ledger(case_id: Optional[str] = None, limit: Optional[int] = None) -> dict:
    if mocked("ledger"):
        return fixtures.load("ledger")
    events = store().events()
    v = verify()
    shown = [e for e in events if case_id is None or e.get("case_id") == case_id]
    if limit:
        shown = shown[-int(limit):]
    head = events[-1] if events else None
    return {"events": shown, "verify": v, "checkpoint": latest_checkpoint(), "backend": backend(),
            "head": {"seq": head["seq"], "hash": head["hash"]} if head else None}


def events_after(seq: int) -> list[dict]:
    """New events after `seq` (for the SSE stream)."""
    return store().events_after(seq)


# ---------- demo: tamper and repair

def _set_path(obj: dict, path: str, value) -> None:
    keys_ = path.split(".")
    for k in keys_[:-1]:
        if not isinstance(obj.get(k), dict):
            obj[k] = {}
        obj = obj[k]
    obj[keys_[-1]] = value


def tamper(seq: int, field: str, value, as_user: str = "admin") -> dict:
    """DEMO ONLY: edit a stored event directly (bypassing log_event), then return the ledger + verify.
    as_user="app": try it with the app's own database user -> MongoDB refuses (append-only role).
    as_user="admin": the admin user forces it through -> the hash chain catches it."""
    if mocked("ledger"):
        return fixtures.load("ledger_tampered")
    if field.split(".")[0] in ("seq",):
        raise ValueError("seq cannot be tampered (it is the storage key)")
    s = store() if as_user == "app" else admin_store()
    e = s.get(seq)
    if e is None:
        raise KeyError(f"no event with seq {seq}")
    edited = json.loads(json.dumps(e))
    _set_path(edited, field, chain.clean(value))
    try:
        s.replace(seq, edited)
    except Exception as ex:  # noqa: BLE001 - the app role is not allowed to update events
        from server.ledger.guards import describe
        return {**get_ledger(), "tampered": None, "refused": {"as_user": as_user, "seq": seq, **describe(ex)}}
    _tamper_backup.setdefault(seq, json.loads(json.dumps(e)))
    return {**get_ledger(), "tampered": {"seq": seq, "field": field, "value": value, "as_user": as_user},
            "refused": None}


def tamper_both(seq: int, field: str, value) -> dict:
    """The two-layer demo in one call. 1) The app's own user tries the edit: MongoDB blocks it.
    2) The admin user forces it: the hash chain (and signed checkpoint) catches it."""
    if mocked("ledger"):
        return fixtures.load("ledger_tampered")
    separate_admin = store().name == "mongodb" and admin_store() is not store()
    if separate_admin:
        a = tamper(seq, field, value, as_user="app")
        ref = a.get("refused")
        app_attempt = {"blocked": bool(ref), "why": (ref or {}).get("why"), "error": (ref or {}).get("error")}
    else:
        app_attempt = {"blocked": False, "why": None, "error": None,
                       "note": "no separate admin user (MONGODB_ADMIN_URI): the append-only role is not in use"}
    out = tamper(seq, field, value, as_user="admin")
    v = out["verify"]
    return {**out, "app_attempt": app_attempt,
            "admin_edit": {"seq": seq, "field": field, "applied": out.get("tampered") is not None},
            "chain": {"ok": v["ok"], "broken_at": v["first_bad_seq"], "reason": v.get("reason")}}


def repair() -> dict:
    """DEMO ONLY: put back the events changed by tamper() so the next rehearsal starts green."""
    if mocked("ledger"):
        return fixtures.load("ledger")
    s = admin_store()
    restored = sorted(_tamper_backup)
    for seq in restored:
        s.replace(seq, _tamper_backup[seq])
    _tamper_backup.clear()
    return {**get_ledger(), "restored": restored}
