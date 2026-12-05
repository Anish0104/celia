"""K0: with learning mocked, /outcomes and /preferences return fixtures; rerank is identity."""
import copy

from fastapi.testclient import TestClient

from server.learning import api
from server.main import app
from shared import contracts as C
from shared import fixtures

client = TestClient(app)


def test_post_outcomes():
    body = fixtures.load("outcome")
    body.pop("brier")
    r = client.post("/outcomes", json=body)
    assert r.status_code == 200
    C.Outcome.model_validate(r.json()["outcome"])
    C.Trust.model_validate(r.json()["trust"])


def test_post_preferences():
    pref = {"decision_id": "dec_9a1", "shown": ["idea_plan3", "idea_disc10"], "chosen": "idea_disc10",
            "rejected": ["idea_plan3"], "approver": "judge-1", "ts": "2026-12-05T15:10:00Z"}
    r = client.post("/preferences", json=pref)
    assert r.status_code == 200 and r.json() == {"ok": True}


def test_rerank_stub_is_identity():
    ideas = fixtures.load("decision")["ideas"]
    before = copy.deepcopy(ideas)
    assert api.rerank(ideas, fixtures.load("case")) == before
