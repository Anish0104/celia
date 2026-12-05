"""payee_verified: money may only go to an account the payee registry (POST /payees/check) verified.
Runs the real ledger and the local payee registry in a temp dir (never Atlas)."""
import copy

import pytest
from fastapi.testclient import TestClient

from server.main import app
from server.policy import api
from shared import fixtures

CASE = fixtures.load("case")  # Acme Corp, C-0042
ACME = {"customer_id": "C-0042", "account_number": "000123456789", "routing": "110000000"}
REFUND = {"idea_id": "idea_refund", "type": "refund_or_credit", "label": "Refund",
          "terms": {"amount_cents": 100000}}


@pytest.fixture(autouse=True)
def registry(tmp_path, monkeypatch):
    monkeypatch.setenv("MOCK_POLICY", "0")
    monkeypatch.setenv("MOCK_LEDGER", "0")
    monkeypatch.setenv("MV_STATE_DIR", str(tmp_path))
    monkeypatch.setenv("LEDGER_DEV_KEY_FILE", str(tmp_path / "dev_key"))
    for var in ("MONGODB_URI", "MONGODB_ADMIN_URI", "LEDGER_SIGNING_KEY", "LEDGER_RETIRED_KEYS", "PAYEE_MASTER_KEY"):
        monkeypatch.delenv(var, raising=False)
    from server.ledger import api as ledger, keys
    keys.signing_key.cache_clear()
    ledger.reset_store()
    yield
    ledger.reset_store()
    keys.signing_key.cache_clear()


def refund_to(account, routing=None, on_file=None):
    idea = copy.deepcopy(REFUND)
    idea["terms"]["account_number"] = account
    if routing is not None:
        idea["terms"]["routing"] = routing
    case = copy.deepcopy(CASE)
    if on_file:
        case["customer"]["account_on_file"] = on_file
    return idea, case


def violation(result, rule="payee_verified"):
    return next((v for v in result["violations"] if v["rule"] == rule), None)


def test_verified_account_passes():
    idea, case = refund_to(ACME["account_number"], ACME["routing"], on_file=ACME["account_number"])
    r = api.check(idea, case)
    assert violation(r) is None and violation(r, "payee_on_file") is None and r["allowed"] is True


def test_verified_account_passes_payee_on_file_even_if_the_case_does_not_name_it():
    r = api.check(*refund_to("0001-2345-6789", ACME["routing"]))  # the registry verifies it
    assert r["allowed"] is True and r["violations"] == []


def test_routing_alone_is_not_a_destination():
    plan = copy.deepcopy(fixtures.load("decision")["ideas"][0])
    plan["terms"].update(payee="account_on_file", routing="110000000")
    assert api.check(plan, CASE) == {"allowed": True, "violations": []}


def test_account_without_routing_is_not_verified():
    # the registry matches account AND routing, so an account number alone can't be verified
    r = api.check(*refund_to(ACME["account_number"], on_file=ACME["account_number"]))
    assert r["allowed"] is False and violation(r)["message"] == "Doesn't match the verified account on file"


def test_mismatch_is_blocked_with_a_plain_reason():
    r = api.check(*refund_to("99-0412", "026009593"))
    assert violation(r) == {"rule": "payee_verified", "message": "Doesn't match the verified account on file"}
    assert r["allowed"] is False


def test_right_account_wrong_routing_is_a_mismatch():
    idea, case = refund_to(ACME["account_number"], "021000021", on_file=ACME["account_number"])
    assert violation(api.check(idea, case))["message"] == "Doesn't match the verified account on file"


def test_new_account_in_cooling_off_is_blocked():
    new = {**ACME, "account_number": "555566667777", "payee_name": "Acme Corp"}
    assert TestClient(app).post("/payees/register", json=new).json()["status"] == "cooling_off"
    # even when our records already name it as the account on file, it can't receive money for 72 hours
    idea, case = refund_to(new["account_number"], new["routing"], on_file=new["account_number"])
    r = api.check(idea, case)
    assert violation(r) == {"rule": "payee_verified", "message": "New account, in 72-hour cooling-off"}
    assert r["allowed"] is False


def test_payment_plan_to_a_named_account_is_checked_too():
    plan = copy.deepcopy(fixtures.load("decision")["ideas"][0])
    plan["terms"]["payee_account"] = "998877665544"
    assert violation(api.check(plan, CASE))["message"] == "Doesn't match the verified account on file"


def test_account_on_file_needs_no_lookup(monkeypatch):
    calls = []
    monkeypatch.setattr(api, "payee_status", lambda *a: calls.append(a) or "mismatch")
    plan = copy.deepcopy(fixtures.load("decision")["ideas"][0])
    plan["terms"]["payee"] = "account_on_file"
    assert violation(api.check(plan, CASE)) is None and calls == []


def test_registry_unreachable_leaves_payee_on_file_in_charge(monkeypatch):
    monkeypatch.setenv("MOCK_LEDGER", "1")
    r = api.check(*refund_to("99-0412"))
    assert violation(r) is None and violation(r, "payee_on_file") is not None and r["allowed"] is False
    # without the registry, even Acme's real account is only allowed when our records name it
    r = api.check(*refund_to(ACME["account_number"], ACME["routing"]))
    assert violation(r, "payee_on_file") is not None
    r = api.check(*refund_to(ACME["account_number"], ACME["routing"], on_file=ACME["account_number"]))
    assert r["allowed"] is True


def test_only_last4_reaches_the_ledger():
    from server.ledger import api as ledger
    api.check(*refund_to("998877665544", "026009593"))
    blob = str(ledger.store().events())
    assert "998877665544" not in blob and "5544" in blob
