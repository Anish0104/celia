"""Payee registry. The status rules and endpoints run on the local registry here; the encrypted MongoDB
path (Queryable Encryption) needs a real cluster: python -m server.ledger.setup_payees."""
import json
from datetime import datetime, timedelta, timezone

from fastapi.testclient import TestClient

from server.ledger import payees as P

ACME = {"customer_id": "C-0042", "account_number": "000123456789", "routing": "110000000"}


def test_status_rules():
    now = datetime(2026, 12, 5, 12, tzinfo=timezone.utc)
    old = {"changed_at": "2026-09-01T00:00:00Z"}
    new = {"changed_at": "2026-12-04T12:00:00Z"}
    assert P.status_for(None, False, now)["status"] == "unknown_customer"
    assert P.status_for(old, False, now)["status"] == "mismatch"
    assert P.status_for(old, True, now) == {"match": True, "status": "verified", "cooling_off_until": None}
    s = P.status_for(new, True, now)
    assert s["status"] == "cooling_off" and s["cooling_off_until"] == "2026-12-07T12:00:00Z"


def test_check_endpoints_and_ledger_keeps_only_last4(ledger):
    from server.main import app
    c = TestClient(app)
    r = c.post("/payees/check", json=ACME).json()
    assert r["status"] == "verified" and r["match"] is True and r["mode"] == "local_hmac"
    assert r["on_file"]["account_last4"] == "6789"
    r = c.post("/payees/check", json={**ACME, "account_number": "998877665544"}).json()
    assert r["status"] == "mismatch" and r["match"] is False
    assert c.post("/payees/check", json={**ACME, "customer_id": "C-9"}).json()["status"] == "unknown_customer"
    events = [e for e in ledger.store().events() if e["type"] == "payee_check"]
    assert [e["payload"]["status"] for e in events] == ["verified", "mismatch", "unknown_customer"]
    blob = json.dumps(ledger.store().events())
    assert "000123456789" not in blob and "998877665544" not in blob  # never full numbers in the ledger


def test_changed_account_is_cooling_off_then_reset(ledger):
    from server.main import app
    c = TestClient(app)
    new = {**ACME, "account_number": "555566667777", "payee_name": "Acme Corp"}
    assert c.post("/payees/register", json=new).json()["status"] == "cooling_off"
    r = c.post("/payees/check", json=new).json()
    assert r["status"] == "cooling_off" and r["cooling_off_until"]
    assert c.post("/payees/check", json=ACME).json()["status"] == "mismatch"   # old account no longer on file
    c.post("/demo/navneet/reset")
    assert c.post("/payees/check", json=ACME).json()["status"] == "verified"  # reset restores the seed


def test_raw_view_has_no_plain_numbers(ledger):
    from server.main import app
    raw = TestClient(app).get("/payees/raw_view").json()
    assert raw["documents"][0]["account_last4"] == "6789"
    assert "000123456789" not in json.dumps(raw)


def test_mongo_registry_needs_master_key(ledger, monkeypatch):
    import pytest
    mongomock = pytest.importorskip("mongomock")
    from server.ledger.store import MongoStore
    ledger.reset_store(MongoStore("mongodb://mock", db="t", client=mongomock.MongoClient()))
    monkeypatch.delenv("PAYEE_MASTER_KEY", raising=False)
    from server.main import app
    r = TestClient(app).post("/payees/check", json=ACME)
    assert r.status_code == 503 and "setup_payees" in r.json()["detail"]
