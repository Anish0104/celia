"""Replays the incident on mongomock: a test overwrote a real event's payload and appended test events
plus a checkpoint signed with a test key. The repair must restore the payload (proved by its hash),
cut the test tail, drop the bogus checkpoint, and leave the chain green. Also: the pytest guard."""
import pytest

from shared import fixtures
from server.ledger import keys, repair_atlas
from server.ledger.store import MongoStore

mongomock = pytest.importorskip("mongomock")


def test_repair_restores_payload_and_cuts_test_tail(ledger, monkeypatch):
    monkeypatch.setenv("LEDGER_SIGNING_KEY", "ab" * 32)       # "our" real key
    keys.signing_key.cache_clear()
    s = MongoStore("mongodb://mock", db="t", client=mongomock.MongoClient())
    ledger.reset_store(s)
    for m in ("READER", "TRUST", "LEARNING", "CONTEXT", "POLICY"):
        monkeypatch.setenv(f"MOCK_{m}", "1")
    monkeypatch.setenv("MOCK_DECISION", "0")
    from server.decision import api as decision
    for _ in range(3):
        decision.decide(fixtures.load("case"))                 # 9 events, real policy_checked payloads
    ledger.log_event("case_read", "case_4471", "reader", {"channel": "email"})   # seq 10 -> checkpoint
    real_end = s.last()["seq"]
    pc = next(e for e in s.events() if e["type"] == "policy_checked" and e["seq"] == 4) \
        if any(e["seq"] == 4 and e["type"] == "policy_checked" for e in s.events()) \
        else next(e for e in s.events() if e["type"] == "policy_checked")
    original = pc["payload"]
    s.db.events.update_one({"seq": pc["seq"]}, {"$set": {"payload": {"note": "edited"}}})   # the bad test
    monkeypatch.setenv("LEDGER_SIGNING_KEY", "33" * 32)       # the test key
    keys.signing_key.cache_clear()
    for i in range(11):
        ledger.log_event("case_read", "case_4471", "reader", {"i": i})   # the junk tail (+ a test checkpoint)
    monkeypatch.setenv("LEDGER_SIGNING_KEY", "ab" * 32)
    keys.signing_key.cache_clear()
    assert ledger.verify()["ok"] is False

    p = repair_atlas.plan(s.db, keys.public_hex(keys.signing_key()[0]), {})
    assert [f["seq"] for f in p["payload_fixes"]] == [pc["seq"]] and p["payload_fixes"][0]["payload"] == original
    assert p["first_test_seq"] == real_end + 1 and not p["test_events_not_at_tail"]
    assert p["bad_checkpoints"]
    repair_atlas.apply(s.db, p)
    v = ledger.verify()
    assert v["ok"] is True and v["n_events"] == real_end
    assert s.get(pc["seq"])["payload"] == original


def test_repair_leaves_junk_alone_if_not_at_tail(ledger, monkeypatch):
    s = MongoStore("mongodb://mock", db="t2", client=mongomock.MongoClient())
    ledger.reset_store(s)
    ledger.log_event("case_read", "c", "reader", {"i": 1})      # looks like test data...
    ledger.log_event("decision_made", "c", "decision", {"x": 1})  # ...but real work came after it
    p = repair_atlas.plan(s.db, keys.public_hex(keys.signing_key()[0]), {})
    assert p["first_test_seq"] is None and p["test_events_not_at_tail"] == [1]


def test_guard_blocks_real_mongo_under_pytest(ledger, monkeypatch):
    with pytest.raises(RuntimeError, match="off under pytest"):
        MongoStore("mongodb+srv://someone:pw@example.mongodb.net/")
    monkeypatch.setenv("MONGODB_URI", "mongodb+srv://someone:pw@example.mongodb.net/")
    monkeypatch.setenv("MONGODB_ADMIN_URI", "mongodb+srv://admin:pw@example.mongodb.net/")
    ledger.reset_store()
    ledger.log_event("case_read", "c", "reader", {})
    assert ledger.backend() == "jsonl"                        # fell back, never connected
    assert ledger.admin_store() is ledger.store()
