"""K0: with backtest mocked, /backtest returns the fixture shape."""
from fastapi.testclient import TestClient

from server.main import app

client = TestClient(app)


def test_get_backtest():
    r = client.get("/backtest")
    assert r.status_code == 200
    body = r.json()
    for key in ("steps", "brier", "calibration", "coverage"):
        assert key in body
    for s in body["steps"]:
        assert {"t", "limit_cents", "brier", "event"} <= set(s)
        assert isinstance(s["limit_cents"], int)
