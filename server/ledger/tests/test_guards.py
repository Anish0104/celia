"""Append-only ledger. mongomock cannot enforce roles or validators, so the refusals MongoDB gives the
app user are simulated with the same errors (code 13 not authorized, code 121 failed validation).
The real check against Atlas is `python -m server.ledger.setup_atlas`."""
import pytest
from fastapi.testclient import TestClient

from server.ledger import guards as G
from server.ledger.store import MongoStore

mongomock = pytest.importorskip("mongomock")
from pymongo.errors import OperationFailure, WriteError  # noqa: E402


def _stores():
    client = mongomock.MongoClient()
    return MongoStore("mongodb://mock", db="t", client=client), MongoStore("mongodb://mock", db="t", client=client)


def _forbid(store):
    def nope(*a, **k):
        raise OperationFailure("not authorized on moneyverse to execute command { update: \"events\" }", code=13)
    store.replace = nope


def test_app_user_tamper_is_refused_admin_tamper_is_caught(ledger):
    app, admin = _stores()
    _forbid(app)
    ledger.reset_store(app, admin)
    for i in range(4):
        ledger.log_event("case_read", "c", "reader", {"i": i})
    r = ledger.tamper(2, "payload", {"x": 1}, as_user="app")
    assert r["refused"]["why"] == "not authorized (role)" and r["refused"]["code"] == 13
    assert r["tampered"] is None and r["verify"]["ok"] is True
    r = ledger.tamper(2, "payload", {"x": 1}, as_user="admin")
    assert r["refused"] is None and r["verify"]["first_bad_seq"] == 2
    assert ledger.repair()["verify"]["ok"] is True  # repair goes through the admin user


def test_default_tamper_shows_both_layers(ledger):
    """The dashboard's tamper button sends {}: the app attempt is blocked, the admin edit is caught."""
    app, admin = _stores()
    _forbid(app)
    ledger.reset_store(app, admin)
    for i in range(4):
        ledger.log_event("case_read", "c", "reader", {"i": i})
    from server.main import app as fastapi_app
    r = TestClient(fastapi_app).post("/ledger/tamper", json={"seq": 3}).json()
    assert r["verify"]["first_bad_seq"] == 3
    assert r["app_attempt"]["blocked"] is True and r["app_attempt"]["why"] == "not authorized (role)"
    assert r["admin_edit"] == {"seq": 3, "field": "payload", "applied": True}
    assert r["chain"]["ok"] is False and r["chain"]["broken_at"] == 3
    assert ledger.repair()["verify"]["ok"] is True


def test_tamper_without_admin_user_says_so(ledger):
    from server.main import app as fastapi_app
    for i in range(4):
        ledger.log_event("case_read", "c", "reader", {"i": i})
    r = TestClient(fastapi_app).post("/ledger/tamper", json={"seq": 2}).json()
    assert r["app_attempt"]["blocked"] is False and "MONGODB_ADMIN_URI" in r["app_attempt"]["note"]
    assert r["chain"]["broken_at"] == 2


def test_probe_reports_refusals():
    class Coll:
        def __init__(self, err):
            self.err = err

        def find_one(self, *a, **k):
            return {"seq": 7}

        def update_one(self, *a, **k):
            raise OperationFailure("not authorized", code=13)

        def delete_one(self, *a, **k):
            raise OperationFailure("not authorized", code=13)

        def insert_one(self, *a, **k):
            raise WriteError("Document failed validation", code=121)

    class DB:
        events = Coll(None)
        checkpoints = Coll(None)
    out = G.probe(DB())
    assert out["all_refused"] is True
    assert out["insert_event_without_valid_hash"]["why"] == "failed validation (schema)"
    assert out["edit_event"]["why"] == "not authorized (role)"


def test_probe_without_guards_is_honest_and_cleans_up(ledger):
    """Without the role and validator (plain mongomock) the probe says ALLOWED, and the bad insert is
    removed by the admin so the chain stays intact."""
    app, admin = _stores()
    ledger.reset_store(app, admin)
    for i in range(3):
        ledger.log_event("case_read", "c", "reader", {"i": i})
    out = G.probe(app.db, admin.db)
    assert out["all_refused"] is False and out["edit_event"]["result"] == "ALLOWED"
    assert out["insert_event_without_valid_hash"]["cleaned_up_by_admin"] is True
    assert app.db.events.count_documents({"event_id": "evt_probe"}) == 0


def test_schema_rejects_bad_hashes():
    import re
    p = G.EVENT_SCHEMA["$jsonSchema"]["properties"]
    assert re.match(p["hash"]["pattern"], "a" * 64) and not re.match(p["hash"]["pattern"], "not-a-hash")
    assert set(G.EVENT_SCHEMA["$jsonSchema"]["required"]) >= {"seq", "prev_hash", "hash"}
    assert {r["collection"] for r in G.APP_ROLE["privileges"] if "update" in r["actions"]}.isdisjoint(
        {"events", "checkpoints"})


def test_guards_endpoint_on_jsonl(ledger):
    from server.main import app
    r = TestClient(app).post("/ledger/guards/check").json()
    assert r["backend"] == "jsonl" and r["all_refused"] is False


def test_atlas_code_8000_reads_as_role_refusal():
    e = OperationFailure("user is not allowed to do action [update] on [moneyverse.events]", code=8000)
    assert G.describe(e)["why"] == "not authorized (role)"
