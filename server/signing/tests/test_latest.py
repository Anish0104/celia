"""GET /intents/latest: newest pending intent for the phone page /approve/latest."""
from fastapi.testclient import TestClient

from server.main import app
from server.signing import api
from shared import contracts as C

client = TestClient(app)


def test_latest_mock_returns_fixture(monkeypatch):
    monkeypatch.setenv("MOCK_SIGNING", "1")
    r = client.get("/intents/latest")
    assert r.status_code == 200
    C.Intent.model_validate(r.json())
    assert r.json()["status"] == "pending"


def test_latest_real_empty_is_404(monkeypatch):
    monkeypatch.setenv("MOCK_SIGNING", "0")
    monkeypatch.setattr(api, "INTENTS", {})
    assert client.get("/intents/latest").status_code == 404


def test_latest_real_picks_newest_pending(monkeypatch):
    monkeypatch.setenv("MOCK_SIGNING", "0")
    monkeypatch.setattr(api, "INTENTS", {
        "int_a": {"intent_id": "int_a", "status": "pending"},
        "int_b": {"intent_id": "int_b", "status": "pending"},
        "int_c": {"intent_id": "int_c", "status": "signed"},
    })
    assert client.get("/intents/latest").json()["intent_id"] == "int_b"
