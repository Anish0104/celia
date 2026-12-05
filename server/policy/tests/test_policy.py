"""Policy rules (CONTRACTS section 3), run for real with MOCK_POLICY=0."""
import copy

import pytest
from fastapi.testclient import TestClient

from server.main import app
from server.policy import api
from shared import contracts as C
from shared import fixtures

client = TestClient(app)
CASE = fixtures.load("case")  # Acme Corp, 6 years, invoice $48,000
IDEAS = {i["idea_id"]: i for i in fixtures.load("decision")["ideas"]}


@pytest.fixture(autouse=True)
def real_policy(monkeypatch):
    monkeypatch.setenv("MOCK_POLICY", "0")


def idea(idea_id, **terms):
    i = copy.deepcopy(IDEAS[idea_id])
    i["terms"].update(terms)
    return i


def rules(result):
    C.PolicyResult.model_validate(result)
    return [v["rule"] for v in result["violations"]]


def test_discount_25_blocked():
    r = api.check(idea("idea_disc10", discount_pct=25), CASE)
    assert not r["allowed"] and "max_discount" in rules(r)


def test_discount_10_allowed():
    assert api.check(idea("idea_disc10"), CASE) == {"allowed": True, "violations": []}


def test_collections_for_6_year_customer_blocked():
    r = api.check(idea("idea_coll"), CASE)
    assert not r["allowed"] and rules(r) == ["no_collections_loyal"]


def test_collections_for_new_customer_allowed():
    case = copy.deepcopy(CASE)
    case["customer"]["years_as_customer"] = 2
    assert api.check(idea("idea_coll"), case)["allowed"]


def test_three_month_plan_allowed():
    r = api.check(idea("idea_plan3"), CASE)
    assert r == {"allowed": True, "violations": []}


def test_plan_over_6_months_blocked():
    r = api.check(idea("idea_plan3", installments=7, amount_each_cents=600000), CASE)
    assert not r["allowed"] and rules(r) == ["max_plan_months"]


def test_different_payee_blocked():
    i = idea("idea_plan3")
    i["payee"] = "99-0412"
    r = api.check(i, CASE)
    assert not r["allowed"] and rules(r) == ["payee_on_file"]


def test_nested_account_in_terms_blocked():
    r = api.check(idea("idea_plan3", account="99-0412"), CASE)
    assert not r["allowed"] and rules(r) == ["payee_on_file"]


def test_account_on_file_allowed():
    i = idea("idea_plan3")
    i["payee"] = "account_on_file"
    assert api.check(i, CASE)["allowed"]


def test_amount_over_invoice_blocked():
    r = api.check(idea("idea_plan3", amount_each_cents=1700000), CASE)  # 3 x $17k = $51k > $48k
    assert not r["allowed"] and rules(r) == ["amount_le_invoice"]


def test_refund_allowed_but_needs_signature():
    i = idea("idea_wait")
    i["type"] = "refund_or_credit"
    r = api.check(i, CASE)
    assert r["allowed"] and r["needs_signature"] is True


def test_non_refund_has_no_signature_mark():
    assert "needs_signature" not in api.check(idea("idea_plan3"), CASE)


def test_endpoint_uses_real_rules():
    r = client.post("/policy/check", json={"idea": idea("idea_coll"), "case": CASE}).json()
    assert rules(r) == ["no_collections_loyal"]


def test_mock_stub_unchanged(monkeypatch):
    monkeypatch.setenv("MOCK_POLICY", "1")
    assert api.check(idea("idea_coll"), CASE)["allowed"]  # stub only checks discount
    assert not api.check(idea("idea_disc10", discount_pct=25), CASE)["allowed"]
