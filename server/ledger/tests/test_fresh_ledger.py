import pytest

from server.ledger import fresh_ledger
from server.ledger.store import MongoStore

mongomock = pytest.importorskip("mongomock")


def test_archive_then_fresh_chain(ledger):
    s = MongoStore("mongodb://mock", db="t", client=mongomock.MongoClient())
    ledger.reset_store(s)
    for i in range(12):
        ledger.log_event("case_read", "c", "reader", {"n": i})
    s.db.decisions.insert_one({"decision_id": "dec_keep"})
    before = len(s.events())
    out = fresh_ledger.archive_and_clear(s.db, "20261205T000000Z")
    assert out["events"] == {"archived_to": "events_archive_20261205T000000Z", "count": before}
    assert s.db["events_archive_20261205T000000Z"].count_documents({}) == before
    assert s.events() == [] and s.checkpoints() == []
    e = ledger.log_event("ledger_reset", None, "ledger", {"archived_events": out["events"]})
    assert e["seq"] == 1 and e["prev_hash"] == "0" * 64
    assert ledger.verify()["ok"] is True
    assert s.db.decisions.count_documents({}) == 1   # decisions untouched
