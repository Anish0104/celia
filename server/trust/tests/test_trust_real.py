"""Checkpoint A: real trust math and endpoints."""
import pytest
from fastapi.testclient import TestClient

from server.main import app
from server.trust import engine
from shared import contracts as C

client = TestClient(app)
T = "2026-12-05"


@pytest.fixture(autouse=True)
def real_trust(monkeypatch, tmp_path):
    monkeypatch.setenv("MOCK_TRUST", "0")
    monkeypatch.setenv("MV_STATE_DIR", str(tmp_path))


def test_fresh_limit_is_5k():
    s = engine.fresh()
    assert abs(engine.lower_bound(s) - 0.1) < 1e-9
    assert engine.limit_cents(s) == 500000
    t = client.get("/trust").json()
    C.Trust.model_validate(t)
    assert t["limit_cents"] == 500000 and isinstance(t["limit_cents"], int)


def test_weight_and_update():
    s, _ = engine.apply_outcome(engine.fresh(), 0.9, True, 4_800_000, T)
    w = 4.8
    b = (0.9 - 1) ** 2
    assert s["alpha"] == pytest.approx(1 + w * (1 - b))
    assert s["beta"] == pytest.approx(1 + w * b)
    assert engine.weight(100) == 0.2 and engine.weight(10**9) == 5


def test_big_miss_halves():
    s = engine.fresh()
    for _ in range(5):
        s, _ = engine.apply_outcome(s, 0.9, True, 1_000_000, T)
    before = engine.limit_cents(s)
    s2, events = engine.apply_outcome(s, 0.85, False, 1_000_000, T)
    assert s2["halvings"] == 1
    assert events[0]["payload"]["event"] == "big_miss"
    # the outcome also adds evidence to beta, so the limit falls by at least half
    assert engine.limit_cents(s2) <= before / 2


def test_three_good_outcomes_undo_a_halving():
    s = dict(engine.fresh(), halvings=1)
    for _ in range(3):
        s, _ = engine.apply_outcome(s, 0.95, True, 1_000_000, T)
    assert s["halvings"] == 0


def test_promotion_needs_approval():
    s = engine.fresh()
    events = []
    while not s["pending_promotion"]:
        s, events = engine.apply_outcome(s, 0.99, True, 5_000_000, T)
    assert any(e["type"] == "promotion_requested" for e in events)
    assert engine.lower_bound(s) >= 0.5
    assert s["tier"] == 0
    assert engine.limit_cents(s) == 2_500_000        # capped at tier-0 threshold until approved
    assert s["pending_promotion"]["proposed_ceiling_cents"] == 3_250_000
    s2, _ = engine.approve_promotion(s, T)
    assert s2["tier"] == 1 and engine.limit_cents(s2) > engine.limit_cents(s)


def test_promotion_endpoint_without_pending_is_409():
    assert client.post("/trust/promotion/approve", json={}).status_code == 409


def test_seed_from_replay():
    from server.backtest.model import DATA
    if not (DATA / "ar_test.csv").exists():
        pytest.skip("dataset split not present")
    import json
    k = json.loads((DATA / "demo_seed.json").read_text())["K"]
    t = client.post("/trust/seed", json={"replay_steps": k}).json()
    C.Trust.model_validate(t)
    assert abs(t["limit_cents"] - 2_000_000) <= 100_000
    assert t["seeded_from"]["label"] == "replay on held-out data"
    assert client.get("/trust").json()["limit_cents"] == t["limit_cents"]  # persisted
    assert client.post("/trust/seed", json={"replay_steps": 10_000}).status_code == 422


def test_state_persists_across_reload(tmp_path):
    from server.trust import api
    api.record_outcome(0.9, True, 2_000_000, "case_x")
    assert (tmp_path / "trust_state.json").exists()
    assert api.current()["n_outcomes"] == 1


def test_seed_stop_at_pending_promotion_then_real_approve():
    from server.backtest.model import DATA
    if not (DATA / "ar_test.csv").exists() and not (DATA / "backtest.json").exists():
        pytest.skip("no replay available")
    t = client.post("/trust/seed", json={"replay_steps": 17, "stop_at_pending_promotion": True}).json()
    C.Trust.model_validate(t)
    p = t["pending_promotion"]
    assert p and p["to_tier"] == t["tier"] + 1
    assert p["proposed_ceiling_cents"] > t["ceiling_cents"]
    assert t["seeded_from"]["stopped_at_pending_promotion"] is True
    assert t["seeded_from"]["replay_steps"] >= 17
    assert t["history"][-1]["event"] == "promotion_requested"

    r = client.post("/trust/promotion/approve", json={})
    assert r.status_code == 200
    after = r.json()
    assert after["tier"] == t["tier"] + 1
    assert after["ceiling_cents"] == p["proposed_ceiling_cents"]
    assert after["limit_cents"] >= t["limit_cents"]
    # nothing left to approve
    assert client.post("/trust/promotion/approve", json={}).status_code == 409


def test_seed_stop_without_later_promotion_is_422():
    from server.backtest.model import DATA
    if not (DATA / "backtest.json").exists():
        pytest.skip("no replay available")
    assert client.post("/trust/seed", json={"replay_steps": 199, "stop_at_pending_promotion": True}).status_code == 422


def test_seed_at_promotion_tier():
    from server.backtest.model import DATA
    if not (DATA / "backtest.json").exists():
        pytest.skip("no replay available")
    t = client.post("/trust/seed", json={"replay_steps": 0, "stop_at_pending_promotion": True,
                                         "promotion_tier": 2}).json()
    assert t["tier"] == 1 and t["pending_promotion"]["to_tier"] == 2
    assert t["pending_promotion"]["proposed_ceiling_cents"] == 4_000_000
    assert client.post("/trust/seed", json={"replay_steps": 0, "stop_at_pending_promotion": True,
                                            "promotion_tier": 3}).status_code in (200, 422)
