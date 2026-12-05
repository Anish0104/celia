"""The news watcher keeps its place: after a restart it continues where it stopped."""
import threading
import time

import pytest


def _run(ledger, got, seconds=0.6):
    stop = threading.Event()
    t = threading.Thread(target=ledger.watch_news, args=(got.append, stop, 0.05), daemon=True)
    t.start()
    return stop, t


def _wait(cond, timeout=3):
    end = time.time() + timeout
    while time.time() < end and not cond():
        time.sleep(0.05)


def test_polling_resumes_after_restart(ledger):
    ledger.insert_news({"customer_id": "C-1", "title": "old news", "url": "u0"})
    got = []
    stop, t = _run(ledger, got)
    time.sleep(0.2)
    ledger.insert_news({"customer_id": "C-1", "title": "A", "url": "u1"})
    _wait(lambda: len(got) == 1)
    stop.set(), t.join(2)
    ledger.insert_news({"customer_id": "C-1", "title": "B (while down)", "url": "u2"})  # server is down
    got2 = []
    stop, t = _run(ledger, got2)
    _wait(lambda: len(got2) == 1)
    stop.set(), t.join(2)
    assert [d["title"] for d in got] == ["A"]               # existing news is not replayed on first start
    assert [d["title"] for d in got2] == ["B (while down)"]  # missed news is picked up, A is not repeated
    assert ledger.store().get_doc(ledger.WATCHERS, "news")["mode"] == "polling"


class FakeStream:
    def __init__(self, changes, token):
        self.changes, self.resume_token = list(changes), token

    def __enter__(self):
        return self

    def __exit__(self, *a):
        return False

    def try_next(self):
        if self.changes:
            c = self.changes.pop(0)
            self.resume_token = {"_data": f"tok-{c['fullDocument']['title']}"}
            return c
        time.sleep(0.02)
        return None


def test_change_stream_saves_and_uses_resume_token(ledger, monkeypatch):
    mongomock = pytest.importorskip("mongomock")
    from server.ledger.store import MongoStore
    s = MongoStore("mongodb://mock", db="t", client=mongomock.MongoClient())
    ledger.reset_store(s)
    calls = []

    def watch(pipeline, max_await_time_ms=None, resume_after=None):
        calls.append(resume_after)
        docs = [] if resume_after else [{"fullDocument": {"title": "A", "_id": 1}}]
        if resume_after:
            docs = [{"fullDocument": {"title": "B (while down)", "_id": 2}}]
        return FakeStream(docs, {"_data": "tok-start"})
    monkeypatch.setattr(type(s.db.news), "watch", lambda self, *a, **k: watch(*a, **k), raising=False)

    got = []
    stop, t = _run(ledger, got)
    _wait(lambda: len(got) == 1)
    stop.set(), t.join(2)
    assert ledger.store().get_doc(ledger.WATCHERS, "news")["resume_token"] == {"_data": "tok-A"}
    got2 = []
    stop, t = _run(ledger, got2)
    _wait(lambda: len(got2) == 1)
    stop.set(), t.join(2)
    assert calls == [None, {"_data": "tok-A"}]           # the restart resumed after A
    assert [d["title"] for d in got2] == ["B (while down)"]


def test_role_lists_watchers():
    from server.ledger.guards import APP_ROLE
    w = next(p for p in APP_ROLE["privileges"] if p["collection"] == "watchers")
    assert "update" in w["actions"] and "remove" not in w["actions"]
