"""Payments, real code (MOCK_PAYMENTS=0, MOCK_SIGNING=0): signed + unchanged terms -> mock link -> settle."""
import base64

import pytest
from fastapi.testclient import TestClient

pytest.importorskip("webauthn")  # the software passkey needs its cbor2 + cryptography

from server.learning import api as learning_api
from server.main import app
from server.payments import api as payments
from server.signing import api as signing
from server.signing.tests.softpasskey import ORIGIN, RP_ID, SoftPasskey
from shared import contracts as C
from shared import events, fixtures

client = TestClient(app)


@pytest.fixture
def env(monkeypatch, tmp_path):
    for k, v in {"MOCK_PAYMENTS": "0", "MOCK_SIGNING": "0", "WEBAUTHN_RP_ID": RP_ID, "WEBAUTHN_ORIGIN": ORIGIN}.items():
        monkeypatch.setenv(k, v)
    monkeypatch.setattr(signing, "PASSKEY_FILE", tmp_path / "passkeys.json")
    pk = SoftPasskey()
    monkeypatch.setattr(signing, "PASSKEYS", {"judge-1": [pk.stored()]})
    monkeypatch.setattr(signing, "INTENTS", {})
    monkeypatch.setattr(signing, "SIGNATURES", {})
    monkeypatch.setattr(payments, "PAYMENTS", {})
    log = []
    monkeypatch.setattr(events, "log_event", lambda type, case_id, actor, payload: log.append((type, payload)))
    return pk, log


def pending():
    return client.post("/intents", json={"decision_id": "dec_9a1", "idea_id": "idea_plan3"}).json()


def signed(pk):
    i = pending()
    opts = client.get(f"/intents/{i['intent_id']}/sign-options").json()
    s = client.post(f"/intents/{i['intent_id']}/sign",
                    json=pk.assert_(base64.urlsafe_b64decode(opts["challenge"] + "=="))).json()
    assert s["status"] == "signed"
    return s


def test_pay_pending_intent_409(env):
    r = client.post(f"/intents/{pending()['intent_id']}/pay")
    assert r.status_code == 409 and "not signed" in r.json()["detail"]


def test_pay_unknown_intent_404(env):
    assert client.post("/intents/int_nope/pay").status_code == 404


def test_pay_after_signing_creates_mock_link(env):
    pk, log = env
    s = signed(pk)
    r = client.post(f"/intents/{s['intent_id']}/pay")
    assert r.status_code == 200
    p = r.json()
    assert p["payment_url"] == f"/pay/mock/{s['intent_id']}"
    assert p["status"] == "link_created" and p["provider"] == "mock"
    assert p["installment"] == 1 and p["installments"] == 3 and p["amount_cents"] == 1600000
    assert log[-1][0] == "payment_link_created" and log[-1][1]["hash"] == s["hash"]
    assert signing.INTENTS[s["intent_id"]]["status"] == "signed"  # stays signed until settled
    # idempotent: a second call returns the same link, no second event
    assert client.post(f"/intents/{s['intent_id']}/pay").json() == p
    assert [e for e, _ in log].count("payment_link_created") == 1


def test_pay_after_terms_altered_409(env):
    pk, log = env
    s = signed(pk)
    signing.INTENTS[s["intent_id"]]["terms"]["amount_each_cents"] = 1800000  # stored terms tampered
    r = client.post(f"/intents/{s['intent_id']}/pay")
    assert r.status_code == 409 and "terms changed" in r.json()["detail"]
    assert "payment_link_created" not in [e for e, _ in log]


def test_settle_logs_payment_and_returns_outcome(env):
    pk, log = env
    s = signed(pk)
    client.post(f"/intents/{s['intent_id']}/pay")
    r = client.post(f"/payments/mock/{s['intent_id']}/settle")
    assert r.status_code == 200
    o = r.json()
    C.Outcome.model_validate(o)
    assert o["intent_id"] == s["intent_id"] and o["case_id"] == "case_4471" and o["source"] == "demo"
    assert o["actual"]["paid_on_time"] is True and o["actual"]["recovered_cents"] == 1600000
    assert o["forecast"]["p_on_time"] == 0.8  # the fixture decision carries no p_on_time
    assert o["forecast"]["interval"] == {"lo": "2027-01-03", "hi": "2027-03-20"}  # from the idea's sim
    assert o["payment"]["status"] == "settled" and o["trust"] is not None
    assert "payment_received" in [e for e, _ in log]
    assert signing.INTENTS[s["intent_id"]]["status"] == "paid"
    assert client.post(f"/payments/mock/{s['intent_id']}/settle").status_code == 409  # only once


def test_settle_sends_outcome_to_learning(env, monkeypatch):
    pk, _ = env
    sent = []
    monkeypatch.setattr(learning_api, "score_outcome",
                        lambda o: sent.append(o) or {"outcome": {**o, "outcome_id": "out_x", "brier": 0.04}, "trust": {}})
    s = signed(pk)
    client.post(f"/intents/{s['intent_id']}/pay")
    o = client.post(f"/payments/mock/{s['intent_id']}/settle").json()
    assert sent[0]["source"] == "demo" and sent[0]["actual"]["recovered_cents"] == 1600000
    assert "brier" not in sent[0]  # learning computes it
    assert o["outcome_id"] == "out_x" and o["brier"] == 0.04


def test_settle_without_link_409(env):
    pk, _ = env
    assert client.post(f"/payments/mock/{signed(pk)['intent_id']}/settle").status_code == 409


def test_mock_mode_returns_fixtures(monkeypatch):
    monkeypatch.setenv("MOCK_PAYMENTS", "1")
    assert client.post("/intents/int_77c/pay").json() == fixtures.load("payment")
    assert client.post("/payments/mock/int_77c/settle").json() == fixtures.load("outcome")
