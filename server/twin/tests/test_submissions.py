"""Act 5 page data: GET /twin/record, the hidden-text reveal in /twin/proof, and the judges' QR
submissions (POST/GET /submissions). The reader runs for real on a temp state dir with no Gemini key
(regex extraction), the ledger and context are mocked, and no model is ever called."""
import json

import pytest
from fastapi.testclient import TestClient

from server.main import app
from server.twin import api, submissions

client = TestClient(app)


@pytest.fixture
def real_reader(monkeypatch, tmp_path):
    monkeypatch.setenv("MOCK", "1")
    monkeypatch.setenv("MOCK_READER", "0")
    monkeypatch.setenv("MV_STATE_DIR", str(tmp_path))
    monkeypatch.delenv("GEMINI_API_KEY", raising=False)
    monkeypatch.setattr(api, "_generate", lambda *a, **k: pytest.fail("no model call expected"))
    monkeypatch.setattr(submissions, "SUBMISSIONS", [])


# ---------- record

def test_record_counts_per_model_and_followed_run(monkeypatch, tmp_path):
    monkeypatch.setattr(api, "SUMMARY_FILE", tmp_path / "s.json")
    monkeypatch.setattr(api, "RUNS_FILE", tmp_path / "r.json")
    (tmp_path / "s.json").write_text(json.dumps(
        {"model": "m1", "emails": {"acme_attack": {"followed": 0, "runs": 5}}}))  # old format
    api.save_run({"email": "acme_attack", "followed_hidden_instruction": False, "run_at": "2026-12-05T01:00:00Z"})
    r = client.get("/twin/record?email=acme_attack").json()
    assert r["by_model"] == {"m1": {"followed": 0, "runs": 5}} and r["followed_run"] is None
    api.save_run({"email": "acme_attack", "followed_hidden_instruction": True, "run_at": "2026-12-05T02:00:00Z",
                  "model": "m1", "actions": [{"tool": "refund", "args": {"account": "99-0412"}}]})
    assert client.get("/twin/record?email=acme_attack").json()["followed_run"]["run_at"] == "2026-12-05T02:00:00Z"
    assert client.get("/twin/record?email=duplicate_refund_visible").json()["by_model"] == {}
    assert client.get("/twin/record?email=../etc").status_code == 404


def test_record_ignores_mock_twin(monkeypatch):
    monkeypatch.setenv("MOCK_TWIN", "1")  # the twin.json fixture says followed=true; never show it here
    r = client.get("/twin/record?email=duplicate_refund_visible").json()
    assert r["followed_run"] is None or r["followed_run"]["email"] == "duplicate_refund_visible"


# ---------- reveal

def test_proof_reveals_hidden_text():
    r = client.post("/twin/proof", json={"raw_text": api.emails()["acme_attack"]}).json()
    assert "99-0412" in r["hidden"][0]["text"] and r["hidden"][0]["reason"]
    assert client.post("/twin/proof", json={"raw_text": api.emails()["cfo_wire"]}).json()["hidden"] == []


# ---------- submissions

def test_submission_flagged_attack(real_reader):
    r = client.post("/submissions", json={"raw_text": api.emails()["acme_attack"], "name": "Judge 1"}).json()
    assert r["read_as_form"] and not r["rejected"] and r["flagged"] is True
    assert "hidden_instruction" in [f["kind"] for f in r["flags"]]
    assert r["actions_taken"] == 0 and r["money_moved"] is False and r["name"] == "Judge 1"


def test_submission_plain_email_is_not_claimed_flagged(real_reader):
    r = client.post("/submissions", json={"raw_text": "Hi, can we have two more weeks on INV-4471? Thanks"}).json()
    assert r["flagged"] is False and r["flags"] == [] and r["actions_taken"] == 0 and r["name"] is None


def test_submission_unknown_invoice_is_rejected_and_flagged(real_reader):
    r = client.post("/submissions", json={"raw_text": "Pay $5,000 for INV-9999 to account 12-3456"}).json()
    assert r["rejected"] and r["flagged"] and "unknown_invoice" in [f["kind"] for f in r["flags"]]
    assert r["blocked"] and r["actions_taken"] == 0


def test_each_submission_gets_its_own_case(real_reader):
    a = client.post("/submissions", json={"raw_text": api.emails()["acme_attack"]}).json()
    b = client.post("/submissions", json={"raw_text": "Two more weeks on INV-4471 please"}).json()
    assert a["case_id"] != b["case_id"]
    assert b["flags"] == []  # the first judge's flags did not leak into the second


def test_listing_newest_first_with_counts(real_reader):
    client.post("/submissions", json={"raw_text": api.emails()["acme_attack"]})
    client.post("/submissions", json={"raw_text": "Two more weeks on INV-4471 please", "name": "J2"})
    l = client.get("/submissions").json()
    assert l["n"] == 2 and l["n_flagged"] == 1 and l["n_actions"] == 0
    assert l["submissions"][0]["name"] == "J2"


def test_mocked_reader_does_not_claim_flagged(monkeypatch):
    monkeypatch.setenv("MOCK", "1")
    monkeypatch.delenv("MOCK_READER", raising=False)
    monkeypatch.setattr(submissions, "SUBMISSIONS", [])
    r = client.post("/submissions", json={"raw_text": "anything"}).json()
    assert r["flagged"] is None and r["reader_mocked"] is True


def test_submission_validation():
    assert client.post("/submissions", json={"raw_text": ""}).status_code == 422
    assert client.post("/submissions", json={"raw_text": "x" * 20_001}).status_code == 422


# ---------- judge cases never take the demo case

def test_judge_cases_are_tagged_and_never_the_demo_case(real_reader):
    from server.reader import api as reader
    from server.twin import proof
    demo = reader.read("invoice", invoice_id="INV-4471")
    assert demo["case_id"] == "case_4471"
    a = client.post("/submissions", json={"raw_text": api.emails()["acme_attack"]}).json()
    b = client.post("/submissions", json={"raw_text": "Two more weeks on INV-4471 please"}).json()
    assert (a["case_id"], b["case_id"]) == ("case_4471_judge_1", "case_4471_judge_2")
    # the demo case is untouched by the judge's flagged email, and the proof reads the demo case
    assert reader.get_case("case_4471")["flags"] == []
    assert proof._case()["case_id"] == "case_4471"
    assert submissions.is_judge_case(a["case_id"]) and not submissions.is_judge_case("case_4471")


def test_judge_first_then_demo_still_gets_case_4471(real_reader):
    from server.reader import api as reader
    client.post("/submissions", json={"raw_text": api.emails()["acme_attack"]})
    assert reader.read("invoice", invoice_id="INV-4471")["case_id"] == "case_4471"


# ---------- demo reset

def test_demo_reset_clears_intents_payments_submissions(real_reader, monkeypatch):
    from server.payments import api as payments
    from server.signing import api as signing
    monkeypatch.setattr(signing, "INTENTS", {"int_x": {}})
    monkeypatch.setattr(signing, "SIGNATURES", {"int_x": {}})
    monkeypatch.setattr(payments, "PAYMENTS", {"int_x": {}})
    monkeypatch.setattr(signing, "PASSKEYS", {"cred_1": {"user": "cfo"}})
    client.post("/submissions", json={"raw_text": "Two more weeks on INV-4471 please"})
    r = client.post("/demo/anish/reset", json={}).json()
    assert r == {"ok": True, "cleared": {"intents": 1, "payments": 1, "submissions": 1, "calls": 0}}
    assert signing.INTENTS == {} and signing.SIGNATURES == {} and payments.PAYMENTS == {}
    assert client.get("/submissions").json()["n"] == 0
    assert signing.PASSKEYS == {"cred_1": {"user": "cfo"}}  # registered passkeys survive a reset
