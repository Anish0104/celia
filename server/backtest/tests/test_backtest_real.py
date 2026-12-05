"""Checkpoint A: backtest on held-out data."""
import pytest
from fastapi.testclient import TestClient

from server.backtest.model import DATA, add_features, load_split
from server.main import app

client = TestClient(app)
pytestmark = pytest.mark.skipif(not (DATA / "ar_test.csv").exists(), reason="dataset split not present")


@pytest.fixture(autouse=True)
def real(monkeypatch):
    monkeypatch.setenv("MOCK_BACKTEST", "0")


def test_backtest_shape_and_labels():
    b = client.get("/backtest").json()
    assert b["label"] == "replay on held-out data"
    assert 190 <= len(b["steps"]) <= 200
    assert len(b["calibration"]) == 5
    assert sum(c["n"] for c in b["calibration"]) == b["n_test"]
    assert 0 < b["brier"] < b["brier_baseline"]
    from server.decision.model import MODEL_FILE
    if MODEL_FILE.exists():  # Navneet's survival model: real coverage of his 80% interval
        assert 0 < b["coverage"] <= 1 and b["coverage_target"] == 0.8
        assert b["model"].startswith("surv-") and b["comparison_model"]["brier"] > 0
    else:
        assert b["coverage"] is None
    assert b["coverage_note"]
    assert all(isinstance(s["limit_cents"], int) for s in b["steps"])
    assert not any(k.startswith("_") for k in b)


def test_replay_is_date_ordered_and_held_out():
    b = client.get("/backtest").json()
    train, test = load_split()
    dates = [s["t"] for s in b["steps"]]
    assert dates == sorted(dates)
    assert min(dates) >= test["InvoiceDate"].min().strftime("%Y-%m-%d")
    train_ids = {f"INV-{n}" for n in train["invoiceNumber"]}
    assert not train_ids & {s["invoice"] for s in b["steps"]}


def test_replay_shows_promotion_and_big_miss():
    events = {s["event"] for s in client.get("/backtest").json()["steps"]}
    assert "promotion" in events and "big_miss" in events


def test_features_never_peek_ahead():
    train, _ = load_split()
    f = add_features(train, train)
    first = f.groupby("customerID").head(1)  # a customer's first invoice has nothing settled before it
    assert (first["has_prior"] == 0).all()
