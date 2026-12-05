"""News arrives -> re-run the decision for that customer's open case, and log decision_rerun.

A background thread watches the ledger's `news` collection (MongoDB change stream, or polling as the
fallback). News items that arrive together are batched for NEWS_RERUN_DEBOUNCE_SECONDS, so a burst of
three articles gives one re-run. Items already seen for that customer are skipped.
Starts with the API when the decision module is real (MOCK_DECISION=0); off under pytest.
"""
from __future__ import annotations

import os
import queue
import threading
import time
from typing import Optional

from shared.config import mocked
from server.decision import assumptions as A
from server.decision import news as N

ACTOR = "decision"
_q: "queue.Queue[dict]" = queue.Queue()
_stop = threading.Event()
_threads: list[threading.Thread] = []
_seen: set[tuple[str, str]] = set()
_lock = threading.Lock()
STATUS = {"running": False, "mode": None, "reruns": 0, "last": None}


def _case(case_id: str) -> Optional[dict]:
    from server.reader import api as reader
    try:
        return reader.get_case(case_id)
    except Exception:  # noqa: BLE001 - case gone (demo reset): nothing to re-run
        return None


def rerun_for(customer_id: str, docs: list[dict]) -> Optional[dict]:
    """Re-run the open case of `customer_id` with the new news. Returns the decision_rerun payload,
    or None if the customer has no open case or all of the news was already seen."""
    from server.decision import api as decision
    from server.ledger import api as ledger
    with _lock:
        fresh = [d for d in docs if (customer_id, N.key(d)) not in _seen and N.key(d)]
        for d in fresh:
            _seen.add((customer_id, N.key(d)))
    if not fresh:
        return None
    open_case = decision.latest_for_customer(customer_id)
    if not open_case:
        return None
    case = _case(open_case["case_id"])
    if case is None:
        return None
    old = decision.get_decision(open_case["decision_id"]) or {}
    new = decision.decide(case, news=fresh)
    payload = {
        "case_id": new["case_id"], "customer_id": customer_id,
        "trigger": [{"title": d.get("title"), "url": d.get("url"), "source": d.get("source"),
                     "label": d.get("label")} for d in fresh],
        "risk_signals": new.get("risk_signals"), "p_default_levels": new.get("p_default_levels"),
        "old_decision_id": old.get("decision_id"), "new_decision_id": new["decision_id"],
        "old_winner_id": old.get("winner_id"), "new_winner_id": new["winner_id"],
        "old_abstain": old.get("abstain"), "new_abstain": new["abstain"],
        "changed": (old.get("winner_id"), old.get("abstain")) != (new["winner_id"], new["abstain"]),
    }
    ledger.log_event("decision_rerun", new["case_id"], ACTOR, payload)
    STATUS["reruns"] += 1
    STATUS["last"] = payload
    return payload


def on_news(doc: dict) -> None:
    """Called by the ledger watcher for each inserted news document."""
    if doc.get("customer_id"):
        _q.put(doc)


def _worker() -> None:
    while not _stop.is_set():
        try:
            first = _q.get(timeout=0.5)
        except queue.Empty:
            continue
        batch = [first]
        deadline = time.time() + A.NEWS_RERUN_DEBOUNCE_SECONDS
        while time.time() < deadline:
            try:
                batch.append(_q.get(timeout=max(0.0, deadline - time.time())))
            except queue.Empty:
                break
        by_customer: dict[str, list[dict]] = {}
        for d in batch:
            by_customer.setdefault(d["customer_id"], []).append(d)
        for cid, docs in by_customer.items():
            try:
                rerun_for(cid, docs)
            except Exception as e:  # noqa: BLE001 - never kill the watcher
                STATUS["last"] = {"error": f"{type(e).__name__}: {e}"[:300], "customer_id": cid}


def _watch() -> None:
    from server.ledger import api as ledger
    while not _stop.is_set():
        try:
            STATUS["mode"] = "change_stream" if ledger.backend() == "mongodb" else "polling"
            STATUS["mode"] = ledger.watch_news(on_news, _stop)
        except Exception as e:  # noqa: BLE001
            STATUS["last"] = {"error": f"watcher: {type(e).__name__}: {e}"[:300]}
            _stop.wait(2.0)


def start() -> bool:
    """Start the watcher once. Off when the decision module is mocked or under pytest."""
    if STATUS["running"] or mocked("decision") or os.getenv("PYTEST_CURRENT_TEST") \
            or os.getenv("NEWS_RERUN", "1") == "0":
        return False
    _stop.clear()
    for target in (_watch, _worker):
        t = threading.Thread(target=target, daemon=True, name=f"news-{target.__name__}")
        t.start()
        _threads.append(t)
    STATUS["running"] = True
    return True


def reset() -> None:
    """Forget which news was seen (demo reset)."""
    with _lock:
        _seen.clear()
    STATUS["reruns"], STATUS["last"] = 0, None


def stop() -> None:
    _stop.set()
    STATUS["running"] = False
