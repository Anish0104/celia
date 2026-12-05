import json

import pytest
from fastapi.testclient import TestClient

from shared.canonical import canonical_json, sha256_hex
from server.ledger import chain, keys
from server.ledger.store import JsonlStore, MongoStore


def _log_n(api, n, case_id="case_4471"):
    return [api.log_event("case_read", case_id, "reader", {"i": i}) for i in range(n)]


def test_chain_follows_contract_formula(ledger):
    _log_n(ledger, 3)
    events = [e for e in ledger.store().events() if e["type"] == "case_read"]
    prev = ledger.store().events()[0]["prev_hash"]
    assert prev == chain.GENESIS
    for e in ledger.store().events():
        body = {k: e[k] for k in ("seq", "ts", "type", "case_id", "actor", "payload")}
        assert e["prev_hash"] == prev
        assert e["hash"] == sha256_hex(prev + canonical_json(body))
        prev = e["hash"]
    assert [e["payload"]["i"] for e in events] == [0, 1, 2]
    assert ledger.verify()["ok"] is True


def test_no_mongo_uri_logs_fallback_once(ledger):
    _log_n(ledger, 3)
    types = [e["type"] for e in ledger.store().events()]
    assert types.count("fallback_used") == 1 and types[0] == "fallback_used"
    assert ledger.backend() == "jsonl"


def test_tamper_turns_red_from_that_seq_and_repair_restores(ledger):
    _log_n(ledger, 5)
    out = ledger.tamper(3, "payload.note", "rules SKIPPED")
    assert out["verify"] == {**out["verify"], "ok": False, "first_bad_seq": 3}
    assert out["tampered"]["seq"] == 3
    fixed = ledger.repair()
    assert fixed["verify"]["ok"] is True and fixed["restored"] == [3]


def test_checkpoint_every_10_and_signed(ledger):
    _log_n(ledger, 12)
    cps = ledger.store().checkpoints()
    assert [c["seq"] for c in cps] == [10]  # seq 1 is fallback_used, seq 11 is ledger_checkpoint
    cp = ledger.latest_checkpoint()
    assert cp["ok"] is True and keys.verify_signature(cp)
    assert any(e["type"] == "ledger_checkpoint" for e in ledger.store().events())
    assert ledger.verify()["ok"] is True


def test_full_rewrite_is_caught_by_signed_checkpoint(ledger):
    """An attacker who edits an event AND recomputes every hash after it keeps the chain consistent,
    but the signed checkpoint no longer matches."""
    _log_n(ledger, 12)
    s = ledger.store()
    events = s.events()
    events[2]["payload"] = {"i": "forged"}
    prev = chain.GENESIS
    for e in events:
        e["prev_hash"] = prev
        e["hash"] = chain.event_hash(prev, e)
        prev = e["hash"]
    for e in events:
        s.replace(e["seq"], e)
    assert chain.verify_chain(s.events())["ok"] is True
    v = ledger.verify()
    assert v["ok"] is False and v["reason"] == "checkpoint_head_mismatch" and v["first_bad_seq"] == 1


def test_forged_signature_rejected(ledger):
    _log_n(ledger, 10)
    cp = dict(ledger.store().checkpoints()[-1])
    cp["signature"] = "00" * 64
    assert keys.verify_signature(cp) is False


def test_case_filter_keeps_global_verify(ledger):
    _log_n(ledger, 2, "case_a")
    _log_n(ledger, 2, "case_b")
    out = ledger.get_ledger("case_a")
    assert {e["case_id"] for e in out["events"]} == {"case_a"}
    assert out["verify"]["ok"] is True and out["backend"] == "jsonl"


def test_log_event_never_raises(ledger, monkeypatch):
    def boom(*a, **k):
        raise OSError("disk full")
    monkeypatch.setattr(JsonlStore, "append", boom)
    e = ledger.log_event("case_read", "case_x", "reader", {"x": 1})
    assert e["type"] == "case_read" and "fallback_used" in e


def test_payload_is_stored_as_hashed(ledger):
    e = ledger.log_event("decision_made", "c", "decision", {"t": (1, 2), "n": 1.5})
    stored = ledger.store().get(e["seq"])
    assert stored["payload"] == {"t": [1, 2], "n": 1.5}
    assert ledger.verify()["ok"] is True


def test_insert_news(ledger):
    ledger.insert_news({"title": "Acme layoffs", "customer_id": "C-0042"})
    assert ledger.store().news()[0]["title"] == "Acme layoffs"


def test_mongo_store_same_chain(ledger):
    mongomock = pytest.importorskip("mongomock")
    ledger.reset_store(MongoStore("mongodb://mock", db="t", client=mongomock.MongoClient()))
    _log_n(ledger, 11)
    out = ledger.get_ledger()
    assert out["backend"] == "mongodb" and out["verify"]["ok"] is True
    assert out["checkpoint"]["ok"] is True
    out = ledger.tamper(4, "payload", {"note": "edited"})
    assert out["verify"]["first_bad_seq"] == 4
    assert ledger.repair()["verify"]["ok"] is True


def test_mongo_failure_switches_to_jsonl(ledger):
    mongomock = pytest.importorskip("mongomock")
    m = MongoStore("mongodb://mock", db="t", client=mongomock.MongoClient())
    ledger.reset_store(m)

    def down(*a, **k):
        raise ConnectionError("atlas unreachable")
    m.append = down
    e = ledger.log_event("case_read", "c", "reader", {})
    assert ledger.backend() == "jsonl"
    types = [x["type"] for x in ledger.store().events()]
    assert "case_read" in types and "fallback_used" in types and e["type"] == "case_read"


def test_router_endpoints(ledger):
    from server.main import app
    client = TestClient(app)
    _log_n(ledger, 4)
    body = client.get("/ledger").json()
    assert body["verify"]["ok"] is True and len(body["events"]) == 5  # + fallback_used
    r = client.post("/ledger/tamper", json={"seq": 2, "field": "payload", "value": {"x": 9}}).json()
    assert r["verify"]["first_bad_seq"] == 2
    assert client.post("/ledger/repair").json()["verify"]["ok"] is True
    assert client.post("/ledger/tamper", json={"seq": 999}).status_code == 404
    cp = client.post("/ledger/checkpoint").json()
    assert cp["seq"] == 5 and len(cp["signature"]) == 128


def test_env_key_hex(ledger, monkeypatch):
    monkeypatch.setenv("LEDGER_SIGNING_KEY", "11" * 32)
    keys.signing_key.cache_clear()
    k, source = keys.signing_key()
    assert source == "env"


def test_key_rotation_keeps_old_checkpoints_valid(ledger, monkeypatch, tmp_path):
    """Old checkpoints stay valid under the retired key (only up to the rotation seq); new ones use the new key."""
    monkeypatch.setenv("LEDGER_SIGNING_KEY", "11" * 32)
    monkeypatch.delenv("LEDGER_RETIRED_KEYS", raising=False)
    keys.signing_key.cache_clear()
    _log_n(ledger, 12)
    old_pub = ledger.store().checkpoints()[-1]["public_key"]
    head = ledger.store().last()["seq"]
    monkeypatch.setenv("LEDGER_SIGNING_KEY", "22" * 32)
    keys.signing_key.cache_clear()
    assert ledger.verify()["ok"] is False                      # without retiring the old key: red
    monkeypatch.setenv("LEDGER_RETIRED_KEYS", f"{old_pub}:{head}")
    assert ledger.verify()["ok"] is True                       # retired key trusted up to the head
    ledger.checkpoint()
    _log_n(ledger, 10)
    assert ledger.verify()["ok"] is True
    forged = dict(ledger.store().checkpoints()[0], seq=head + 5)  # old key outside its window
    assert keys.verify_signature(forged) is False


def test_rotate_key_script(ledger, monkeypatch, tmp_path):
    from server.ledger import rotate_key
    env = tmp_path / ".env"
    env.write_text("MOCK=1\nLEDGER_SIGNING_KEY=" + "33" * 32 + "\nOTHER=x\n")
    monkeypatch.setattr(rotate_key, "ENV", env)
    monkeypatch.delenv("LEDGER_RETIRED_KEYS", raising=False)  # main() sets it; monkeypatch restores it
    monkeypatch.setenv("LEDGER_SIGNING_KEY", "33" * 32)
    keys.signing_key.cache_clear()
    _log_n(ledger, 11)
    assert rotate_key.main() == 0
    text = env.read_text()
    assert ("LEDGER_SIGNING_KEY=" + "33" * 32) not in text and "LEDGER_RETIRED_KEYS=" in text and "OTHER=x" in text
    assert ledger.verify()["ok"] is True
    assert any(e["type"] == "ledger_key_rotated" for e in ledger.store().events())
