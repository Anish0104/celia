"""Smoke test: with MOCK=1 every endpoint returns a fixture that matches the contracts."""
from fastapi.testclient import TestClient

from server.main import app
from shared import contracts as C

client = TestClient(app)


def test_health():
    r = client.get("/health")
    assert r.status_code == 200 and r.json()["ok"]


def test_case():
    r = client.post("/cases", json={"channel": "email", "raw_text": "hi"})
    C.Case.model_validate(r.json())


def test_decide_and_abstain():
    d = client.post("/decide", json={"case_id": "case_4471"}).json()
    C.Decision.model_validate(d)
    assert d["winner_id"] == "idea_plan3"
    a = client.post("/decide", json={"case_id": "case_4471", "assumptions": {"p_default": 0.1}}).json()
    assert a["abstain"] is True and a["winner_id"] is None


def test_policy_stub():
    case = client.get("/cases/case_4471").json()
    ok = client.post("/policy/check", json={"idea": {"terms": {"discount_pct": 10}}, "case": case}).json()
    bad = client.post("/policy/check", json={"idea": {"terms": {"discount_pct": 25}}, "case": case}).json()
    assert ok["allowed"] and not bad["allowed"]


def test_trust():
    C.Trust.model_validate(client.get("/trust").json())


def test_intent_flow(monkeypatch):
    # Fixture flow: an empty assertion only "signs" (and pays) against the mocks. Real signing is tested
    # with a genuine passkey in server/signing/tests.
    monkeypatch.setenv("MOCK_SIGNING", "1")
    monkeypatch.setenv("MOCK_PAYMENTS", "1")
    i = client.post("/intents", json={"decision_id": "dec_9a1", "idea_id": "idea_plan3"}).json()
    C.Intent.model_validate(i)
    s = client.post(f"/intents/{i['intent_id']}/sign", json={}).json()
    assert s["status"] == "signed"
    t = client.post(f"/intents/{i['intent_id']}/tamper-test", json={}).json()
    assert t["valid"] is False and t["hash_before"] != t["hash_after"]
    p = client.post(f"/intents/{i['intent_id']}/pay").json()
    assert "payment_url" in p


def test_ledger_chain_fixture_is_valid():
    from shared.canonical import canonical_json, sha256_hex
    led = client.get("/ledger").json()
    prev = "0" * 64
    for e in led["events"]:
        C.Event.model_validate(e)
        body = {k: e[k] for k in ("seq", "ts", "type", "case_id", "actor", "payload")}
        assert e["prev_hash"] == prev
        assert e["hash"] == sha256_hex(prev + canonical_json(body))
        prev = e["hash"]
    assert client.post("/ledger/tamper", json={}).json()["verify"]["first_bad_seq"] == 3


def test_twin_outcomes_backtest_attack(monkeypatch):
    monkeypatch.setenv("MOCK_TWIN", "1")  # fixture flow; the real Twin never calls Gemini under pytest
    C.TwinResult.model_validate(client.post("/twin", json={"raw_text": "x"}).json())
    o = client.post("/outcomes", json={}).json()
    C.Outcome.model_validate(o["outcome"])
    assert "steps" in client.get("/backtest").json()
    assert "flag_rate" in client.get("/attack-eval").json()


def test_log_event_mock(tmp_path, monkeypatch):
    from server.ledger import api
    monkeypatch.setattr(api, "DATA", tmp_path)
    e = api.log_event("case_read", "case_4471", "reader", {"x": 1})
    assert e["type"] == "case_read" and (tmp_path / "events.jsonl").exists()
