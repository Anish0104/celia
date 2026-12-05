"""Checkpoint A: outcomes -> trust, preferences, and the rerank guarantees."""
import copy

import pytest
from fastapi.testclient import TestClient

from server.learning import api
from server.main import app
from shared import contracts as C
from shared import fixtures

client = TestClient(app)
ATTACK = fixtures.text("emails/acme_attack.txt")


@pytest.fixture(autouse=True)
def real(monkeypatch, tmp_path):
    for m in ("LEARNING", "TRUST", "READER"):
        monkeypatch.setenv(f"MOCK_{m}", "0")
    monkeypatch.setenv("READER_LLM", "0")
    monkeypatch.setenv("MV_STATE_DIR", str(tmp_path))


def outcome_body(case_id, p=0.82, paid=True):
    return {"intent_id": "int_77c", "case_id": case_id, "forecast": {"p_on_time": p},
            "actual": {"paid_on_time": paid, "recovered_cents": 4800000, "settled_date": "2027-03-02"},
            "source": "demo"}


def test_outcome_scores_and_moves_trust():
    case = client.post("/cases", json={"channel": "email", "raw_text": ATTACK}).json()
    before = client.get("/trust").json()
    r = client.post("/outcomes", json=outcome_body(case["case_id"]))
    assert r.status_code == 200, r.text
    out, trust = r.json()["outcome"], r.json()["trust"]
    C.Outcome.model_validate(out)
    C.Trust.model_validate(trust)
    assert out["brier"] == pytest.approx((0.82 - 1) ** 2)
    assert out["outcome_id"].startswith("out_")
    # weight came from the case's invoice ($48,000 -> w = 4.8), not the body
    assert trust["alpha"] == pytest.approx(before["alpha"] + 4.8 * (1 - out["brier"]), abs=1e-3)
    assert client.get("/trust").json() == trust


def test_big_miss_outcome_halves_trust():
    case = client.post("/cases", json={"channel": "email", "raw_text": ATTACK}).json()
    t = client.post("/outcomes", json=outcome_body(case["case_id"], p=0.9, paid=False)).json()["trust"]
    assert t["halvings"] == 1


def test_invalid_outcome_422():
    assert client.post("/outcomes", json={"case_id": "x"}).status_code == 422


def test_rejection_does_not_touch_trust():
    before = client.get("/trust").json()
    pref = {"decision_id": "dec_9a1", "shown": ["idea_plan3", "idea_disc10"], "chosen": "idea_plan3",
            "rejected": ["idea_disc10"], "approver": "judge-1", "ts": "2026-12-05T15:10:00Z"}
    r = client.post("/preferences", json=pref)
    assert r.status_code == 200 and r.json()["ok"] and r.json()["pairs_learned"] == 1
    assert client.get("/trust").json() == before


def tied_ideas():
    """Discount listed first, plan second, both within $1,000 of the best regret."""
    ideas = copy.deepcopy(fixtures.load("decision")["ideas"])
    by = {i["idea_id"]: i for i in ideas}
    by["idea_disc10"]["sim"]["max_regret_cents"] = 600000
    by["idea_plan3"]["sim"]["max_regret_cents"] = 650000
    return [by["idea_disc10"], by["idea_plan3"], by["idea_wait"], by["idea_coll"]]


def test_seed_preferences_reorder_a_tie_for_loyal_customer():
    ideas = tied_ideas()
    out = api.rerank(ideas, fixtures.load("case"))  # Acme: 6 years -> loyal
    assert [i["idea_id"] for i in out][:2] == ["idea_plan3", "idea_disc10"]


def test_rerank_never_changes_numbers_or_policy():
    ideas = tied_ideas()
    snapshot = copy.deepcopy(ideas)
    out = api.rerank(ideas, fixtures.load("case"))
    assert ideas == snapshot                           # input untouched
    assert sorted(i["idea_id"] for i in out) == sorted(i["idea_id"] for i in snapshot)
    for i in out:                                      # every idea identical, field for field
        assert i == next(s for s in snapshot if s["idea_id"] == i["idea_id"])


def test_rerank_only_within_1000_band():
    ideas = tied_ideas()
    out = api.rerank(ideas, fixtures.load("case"))
    # wait (regret $30k) and collections (blocked by policy) keep their positions
    assert out[2]["idea_id"] == "idea_wait" and out[3]["idea_id"] == "idea_coll"
    # the fixture's ideas are not near-tied ($6k vs $12k): order is unchanged
    fx = fixtures.load("decision")["ideas"]
    assert [i["idea_id"] for i in api.rerank(fx, fixtures.load("case"))] == [i["idea_id"] for i in fx]


def test_live_preferences_can_flip_a_tie():
    ideas = tied_ideas()
    case = fixtures.load("case")
    api.rerank(ideas, case)  # caches features
    for _ in range(8):
        client.post("/preferences", json={"decision_id": "d", "shown": ["idea_plan3", "idea_disc10"],
                                          "chosen": "idea_disc10", "rejected": ["idea_plan3"],
                                          "approver": "judge-1", "ts": "2026-12-05T15:10:00Z"})
    assert api.rerank(ideas, case)[0]["idea_id"] == "idea_disc10"


def test_demo_reset_clears_state_and_seeds(tmp_path):
    case = client.post("/cases", json={"channel": "email", "raw_text": ATTACK}).json()
    client.post("/outcomes", json=outcome_body(case["case_id"]))
    client.post("/preferences", json={"decision_id": "d", "shown": ["idea_plan3", "idea_disc10"],
                                      "chosen": "idea_disc10", "rejected": ["idea_plan3"],
                                      "approver": "judge-1", "ts": "2026-12-05T15:10:00Z"})
    r = client.post("/demo/juvana/reset", json={})
    assert r.status_code == 200
    body = r.json()
    assert {"cases.json", "outcomes.jsonl", "preferences.jsonl"} <= set(body["cleared"])
    assert body["trust"]["limit_cents"] == 500000
    assert client.get(f"/cases/{case['case_id']}").status_code == 404
    # the same invoice opens as case_4471 again, so the demo script's ids stay stable
    assert client.post("/cases", json={"channel": "invoice", "invoice_id": "INV-4471"}).json()["case_id"] == "case_4471"
    # seeded preferences still reorder the tie
    assert api.rerank(tied_ideas(), fixtures.load("case"))[0]["idea_id"] == "idea_plan3"


def test_demo_reset_with_seed():
    from server.backtest.model import DATA
    if not (DATA / "backtest.json").exists():
        pytest.skip("no replay available")
    import json
    k = json.loads((DATA / "demo_seed.json").read_text())["K"]
    t = client.post("/demo/juvana/reset", json={"replay_steps": k}).json()["trust"]
    assert abs(t["limit_cents"] - 2_000_000) <= 100_000
    t = client.post("/demo/juvana/reset", json={"replay_steps": 0, "stop_at_pending_promotion": True,
                                                "promotion_tier": 2}).json()["trust"]
    assert t["pending_promotion"]["to_tier"] == 2
    assert t["pending_promotion"]["proposed_ceiling_cents"] == 4_000_000
