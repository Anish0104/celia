import threading
import time
from datetime import date

import pytest
from fastapi.testclient import TestClient

from shared import fixtures
from server.decision import news as N
from server.decision import rerun

LAYOFFS = {"customer_id": "C-0042", "title": "Illustrative: Acme Corp announces layoffs of 15% of staff",
           "url": "demo://news/1", "published": "2026-12-05", "source": "demo", "label": "illustrative"}


@pytest.fixture(autouse=True)
def fresh_seen():
    rerun._seen.clear()
    yield
    rerun._seen.clear()


def test_distress_rule():
    assert N.risk_signals([LAYOFFS], date(2026, 12, 5))[0]["matched"] == "layoffs"
    calm = {"title": "Illustrative: Acme Corp reports slower Q4 orders", "published": "2026-12-03"}
    assert N.risk_signals([calm], date(2026, 12, 5)) == []
    old = {**LAYOFFS, "published": "2026-01-01"}
    assert N.risk_signals([old], date(2026, 12, 5)) == []  # outside the window
    assert N.p_levels([{"x": 1}]) == [0.06, 0.15, 0.3]


def test_news_changes_the_decision(real):
    c = fixtures.load("case")
    before = real.decide(c, as_of=date(2026, 12, 5))
    after = real.decide(c, as_of=date(2026, 12, 5), news=[LAYOFFS])
    assert before["winner_id"] == "idea_plan3" and not before["risk_signals"]
    assert after["risk_signals"][0]["matched"] == "layoffs" and after["p_default_levels"] == [0.06, 0.15, 0.3]
    assert after["abstain"] and after["abstain_kind"] == "flips_with_risk"
    assert after["abstain_reason"] == ("Acme Corp's news makes this a close call. The payment plan is safer "
                                       "if they survive; the discount is safer if they don't.")
    assert "raised the default-risk range" in after["explanation"]


def test_rerun_for_open_case_logs_decision_rerun(real):
    from server.ledger import api as ledger
    first = real.decide(fixtures.load("case"))
    out = rerun.rerun_for("C-0042", [LAYOFFS])
    assert out["old_decision_id"] == first["decision_id"] and out["new_decision_id"] != first["decision_id"]
    assert out["old_winner_id"] == "idea_plan3" and out["new_abstain"] is True and out["changed"] is True
    ev = [e for e in ledger.store().events() if e["type"] == "decision_rerun"]
    assert len(ev) == 1 and ev[0]["case_id"] == "case_4471"
    assert real.latest_for_customer("C-0042")["decision_id"] == out["new_decision_id"]
    assert ledger.verify()["ok"]


def test_rerun_skips_seen_news_and_unknown_customers(real):
    real.decide(fixtures.load("case"))
    assert rerun.rerun_for("C-0042", [LAYOFFS]) is not None
    assert rerun.rerun_for("C-0042", [LAYOFFS]) is None        # same item again
    assert rerun.rerun_for("C-9999", [{**LAYOFFS, "customer_id": "C-9999"}]) is None  # no open case


def test_watcher_picks_up_inserted_news(real, monkeypatch):
    """The real path: insert_news -> watch_news (polling on JSONL) -> worker -> decision_rerun."""
    from server.decision import assumptions as A
    from server.ledger import api as ledger
    monkeypatch.setattr(A, "NEWS_RERUN_DEBOUNCE_SECONDS", 0.2)
    real.decide(fixtures.load("case"))
    stop = threading.Event()
    monkeypatch.setattr(rerun, "_stop", stop)
    threads = [threading.Thread(target=ledger.watch_news, args=(rerun.on_news, stop, 0.1), daemon=True),
               threading.Thread(target=rerun._worker, daemon=True)]
    for t in threads:
        t.start()
    time.sleep(0.3)
    ledger.insert_news(LAYOFFS)
    ledger.insert_news({**LAYOFFS, "url": "demo://news/2", "title": "Acme Corp misses loan payments"})
    deadline = time.time() + 5
    while time.time() < deadline and not any(e["type"] == "decision_rerun" for e in ledger.store().events()):
        time.sleep(0.1)
    stop.set()
    reruns = [e for e in ledger.store().events() if e["type"] == "decision_rerun"]
    assert len(reruns) == 1, "a burst of news gives one re-run"
    assert len(reruns[0]["payload"]["trigger"]) == 2


def test_mongo_watcher_uses_change_stream_or_falls_back(real):
    mongomock = pytest.importorskip("mongomock")
    from server.ledger import api as ledger
    from server.ledger.store import MongoStore
    ledger.reset_store(MongoStore("mongodb://mock", db="t", client=mongomock.MongoClient()))
    stop = threading.Event()
    got = []
    t = threading.Thread(target=lambda: got.append(ledger.watch_news(lambda d: None, stop, 0.05)), daemon=True)
    t.start()
    time.sleep(0.3)
    stop.set()
    t.join(3)
    assert got and got[0] in ("change_stream", "polling")


def test_routes(real):
    from server.main import app
    c = TestClient(app)
    d = c.post("/decide", json={"case_id": "case_4471"}).json()
    latest = c.get("/decisions/latest", params={"customer_id": "C-0042"}).json()
    assert latest["decision_id"] == d["decision_id"] and latest["decision"]["winner_id"] == d["winner_id"]
    assert c.get("/decisions/latest", params={"customer_id": "nobody"}).status_code == 404
    n = c.post("/ledger/news", json={}).json()
    assert n["news"]["label"] == "illustrative" and n["news"]["source"] == "demo"
    assert c.get("/decisions/rerun/status").json()["running"] is False  # off under pytest


def test_watcher_not_started_when_mocked(monkeypatch):
    monkeypatch.setenv("MOCK_DECISION", "1")
    assert rerun.start() is False


def test_demo_reset_restores_act1(real):
    """After the on-stage news, the reset brings the next run back to the 3-month plan."""
    from fastapi.testclient import TestClient
    from server.ledger import api as ledger
    from server.main import app
    c = TestClient(app)
    c.post("/decide", json={"case_id": "case_4471"})
    c.post("/ledger/news", json={})
    ledger.insert_news({"customer_id": "C-0042", "title": "Real headline, kept", "url": "https://x", "source": "you.com"})
    assert c.post("/decide", json={"case_id": "case_4471"}).json()["abstain"] is True
    n_events = len(ledger.store().events())
    ledger.tamper(2, "payload", {"x": 1})
    r = c.post("/demo/navneet/reset").json()
    assert r["illustrative_news_removed"] == 1 and r["cleared"]["open_cases"] == 1 and r["ledger_restored"] == [2]
    assert [d["title"] for d in ledger.store().news()] == ["Real headline, kept"]
    assert len(ledger.store().events()) >= n_events and ledger.verify()["ok"]
    assert c.post("/decide", json={"case_id": "case_4471"}).json()["winner_id"] == "idea_plan3"
    assert c.get("/decisions/latest", params={"customer_id": "C-0042"}).status_code == 200
