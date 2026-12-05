"""K0: with trust mocked, every trust endpoint returns the Trust fixture."""
from fastapi.testclient import TestClient

from server.main import app
from server.trust import api
from shared import contracts as C

client = TestClient(app)


def test_get_trust():
    r = client.get("/trust")
    assert r.status_code == 200
    C.Trust.model_validate(r.json())


def test_current_stub_is_20k():
    t = api.current()
    C.Trust.model_validate(t)
    assert t["limit_cents"] == 2000000


def test_seed():
    r = client.post("/trust/seed", json={"replay_steps": 40})
    assert r.status_code == 200
    C.Trust.model_validate(r.json())


def test_seed_requires_replay_steps():
    assert client.post("/trust/seed", json={}).status_code == 422


def test_promotion_approve():
    r = client.post("/trust/promotion/approve", json={})
    assert r.status_code == 200
    C.Trust.model_validate(r.json())
