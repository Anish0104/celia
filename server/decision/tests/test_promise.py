from datetime import date

from fastapi.testclient import TestClient

AS_OF = date(2026, 12, 5)


def test_p_pay_by_shape_and_monotone(real):
    ps = [real.p_pay_by("C-0042", 1600000, d, as_of=AS_OF) for d in ("2026-12-10", "2026-12-15", "2027-01-05", "2027-02-01")]
    assert all(0 <= r["p"] <= 1 and 0 <= r["on_time_rate"] <= 1 for r in ps)
    assert [r["p"] for r in ps] == sorted(r["p"] for r in ps)            # later date, higher chance
    assert all(r["p_with_default_risk"]["high"] <= r["p"] + 1e-9 for r in ps)
    r = ps[1]
    assert r["days"] == 10 and r["known_customer"] is True and r["profile"]["avg_days_late"] == 4.1
    assert r == real.p_pay_by("C-0042", 1600000, "2026-12-15", as_of=AS_OF)  # deterministic


def test_past_due_and_unknown_customer(real):
    assert real.p_pay_by("C-0042", 1600000, "2026-12-01", as_of=AS_OF)["p"] == 0.0
    r = real.p_pay_by("C-9999", 1600000, "2026-12-30", as_of=AS_OF)
    assert r["known_customer"] is False and 0 <= r["p"] <= 1


def test_route(real):
    from server.main import app
    c = TestClient(app)
    r = c.get("/p_pay_by", params={"customer_id": "C-0042", "amount_cents": 1600000, "due_date": "2027-01-05"})
    assert r.status_code == 200 and "on_time_rate" in r.json()
    assert c.get("/p_pay_by", params={"customer_id": "C-0042", "amount_cents": 1, "due_date": "soon"}).status_code == 422


def test_route_mocked(monkeypatch):
    monkeypatch.setenv("MOCK_DECISION", "1")
    from server.main import app
    r = TestClient(app).get("/p_pay_by", params={"customer_id": "C-0042", "amount_cents": 1600000, "due_date": "2026-12-15"})
    assert r.json()["label"] == "fixture"
