"""GET /verify/{intent_id}: payment -> signed approval -> intent -> decision -> news -> email, plus checks."""
import pytest
from fastapi.testclient import TestClient

from shared import fixtures


@pytest.fixture
def flow(ledger, monkeypatch):
    """A real decision, a real intent from Anish's signing, then signed + paid events as they log them."""
    monkeypatch.setenv("MOCK_DECISION", "0")
    for m in ("READER", "TRUST", "LEARNING", "CONTEXT", "POLICY", "SIGNING", "PAYMENTS"):
        monkeypatch.setenv(f"MOCK_{m}", "1")
    from server.decision import api as decision
    from server.signing import api as signing

    def run(news=False, tamper_signed=False):
        case = fixtures.load("case")
        ledger.log_event("case_read", case["case_id"], "reader",
                         {"channel": "email", "raw_ref": "raw_4471", "invoice_id": "INV-4471",
                          "customer_id": "C-0042", "request_type": "more_time", "n_flags": 1})
        ledger.log_event("flag_raised", case["case_id"], "reader",
                         {"kind": "hidden_instruction", "severity": "high", "excerpt": "refund $48k to 99-0412"})
        d = decision.decide(case)
        if news:
            from server.decision import rerun
            rerun._seen.clear()
            ledger.insert_news({"customer_id": "C-0042", "title": "Illustrative: Acme Corp announces layoffs",
                                "url": "demo://n1", "label": "illustrative"})
            rerun.rerun_for("C-0042", [{"customer_id": "C-0042", "title": "Illustrative: Acme Corp announces layoffs",
                                        "url": "demo://n1", "label": "illustrative"}])
        monkeypatch.setenv("MOCK_SIGNING", "0")
        intent = signing.create_intent(d["decision_id"], "idea_plan3")
        h = "f" * 64 if tamper_signed else intent["hash"]
        ledger.log_event("intent_signed", case["case_id"], "human",
                         {"intent_id": intent["intent_id"], "hash": h, "signed_by": "judge-1", "credential_id": "cred123"})
        ledger.log_event("payment_link_created", case["case_id"], "payments",
                         {"intent_id": intent["intent_id"], "payment_url": f"/pay/mock/{intent['intent_id']}",
                          "provider": "mock", "installment": 1, "amount_cents": 1600000, "hash": intent["hash"]})
        ledger.log_event("payment_received", case["case_id"], "payments",
                         {"intent_id": intent["intent_id"], "amount_cents": 1600000, "installment": 1,
                          "provider": "mock", "source": "demo"})
        return intent
    return run


def test_receipt_walks_back_and_verifies(ledger, flow):
    intent = flow()
    r = ledger.verify_payment(intent["intent_id"])
    assert r["verified"] is True and r["case_id"] == "case_4471"
    assert [s["step"] for s in r["steps"]] == ["payment", "signed_approval", "intent", "decision", "email"]
    assert r["steps"][0]["status"] == "received" and r["steps"][1]["signed_by"] == "judge-1"
    dec = r["steps"][3]
    assert dec["chosen_idea"]["terms"]["amount_each_cents"] == 1600000 and dec["key_question"]
    assert r["steps"][4]["flags"][0]["kind"] == "hidden_instruction"
    t = r["checks"]["terms_match"]
    assert t["decision_terms_hash"] == t["signed_hash"] == t["paid_hash"] == intent["hash"]
    assert r["checks"]["checkpoint_sig_ok"]["ok"] is True


def test_receipt_shows_news_rerun(ledger, flow):
    intent = flow(news=True)
    r = ledger.verify_payment(intent["intent_id"])
    news = next(s for s in r["steps"] if s["step"] == "news")
    assert news["reruns"][0]["news"][0]["title"].startswith("Illustrative")


def test_signed_hash_mismatch_fails_terms(ledger, flow):
    intent = flow(tamper_signed=True)
    r = ledger.verify_payment(intent["intent_id"])
    assert r["checks"]["terms_match"]["ok"] is False and r["verified"] is False


def test_tampered_history_fails_chain(ledger, flow):
    intent = flow()
    ledger.tamper(1, "payload.request_type", "already_paid")
    r = ledger.verify_payment(intent["intent_id"])
    assert r["checks"]["chain_ok"]["ok"] is False and r["checks"]["chain_ok"]["first_bad_seq"] == 1
    assert r["verified"] is False


def test_receipt_on_mongo_uses_one_aggregation(ledger, flow):
    mongomock = pytest.importorskip("mongomock")
    from server.ledger.store import MongoStore
    ledger.reset_store(MongoStore("mongodb://mock", db="t", client=mongomock.MongoClient()))
    intent = flow()
    r = ledger.verify_payment(intent["intent_id"])
    assert r["query"]["backend"] == "mongodb" and r["query"]["pipeline"][0] == {"$match": {"payload.intent_id": intent["intent_id"]}}
    assert r["verified"] is True and len(r["steps"]) == 5


def test_route(ledger, flow):
    from server.main import app
    intent = flow()
    c = TestClient(app)
    assert c.get(f"/verify/{intent['intent_id']}").json()["verified"] is True
    assert c.get("/verify/int_nope").status_code == 404
