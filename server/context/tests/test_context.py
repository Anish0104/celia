"""Context (You.com news + Cognee memory), real code with MOCK_CONTEXT=0. No network: You.com's
HTTP call and Cognee are replaced with fakes."""
import copy

import pytest
from fastapi.testclient import TestClient

from server.context import api, memory, news
from server.main import app
from shared import contracts as C
from shared import events, fixtures

client = TestClient(app)
CASE = fixtures.load("case")  # Acme Corp, C-0042: FICTIONAL


def web(n=5):
    return {"results": {"web": [{"title": f"Story {i}", "url": f"https://news.example/{i}",
                                 "description": "...", "page_age": f"2026-12-0{i}T10:00:00"} for i in range(1, n + 1)]},
            "metadata": {}}


class FakeHTTP:
    def __init__(self, payload=None, status=200):
        self.payload, self.status, self.calls = payload or web(), status, []

    def __call__(self, url, headers=None, json=None, params=None, timeout=None):
        self.calls.append({"url": url, "headers": headers, "json": json, "params": params})
        outer = self

        class R:
            status_code = outer.status

            def raise_for_status(self):
                if outer.status >= 400:
                    raise RuntimeError(f"HTTP {outer.status}")

            def json(self):
                return outer.payload
        return R()


@pytest.fixture
def env(monkeypatch):
    monkeypatch.setenv("MOCK_CONTEXT", "0")
    monkeypatch.setenv("CONTEXT_LIVE_IN_TESTS", "1")  # safe: the network is faked below
    monkeypatch.setenv("YDC_API_KEY", "test-key")
    for k in ("LLM_API_KEY", "EMBEDDING_API_KEY"):
        monkeypatch.delenv(k, raising=False)  # Cognee unconfigured unless a test says otherwise
    monkeypatch.setattr(news, "_cache", {})
    http = FakeHTTP()
    monkeypatch.setattr(news.httpx, "post", http)
    monkeypatch.setattr(news.httpx, "get", FakeHTTP(status=599))  # GET fallback off unless a test turns it on
    log, stored = [], []
    monkeypatch.setattr(events, "log_event", lambda type, case_id, actor, payload: log.append((type, payload)))
    monkeypatch.setattr(events, "insert_news", lambda doc: stored.append(doc))
    return {"http": http, "log": log, "stored": stored}


def fallbacks(log):
    return {p["component"]: p["reason"] for t, p in log if t == "fallback_used"}


# ---------- news

def test_fallback_when_key_missing(env, monkeypatch):
    monkeypatch.delenv("YDC_API_KEY")
    out = api.enrich(CASE)
    ctx = out["context"]
    assert ctx["news_source"] == "fixture" and ctx["news"][0]["source"] == "fixture"
    assert ctx["news"][0]["title"] == CASE["context"]["news"][0]["title"]
    assert fallbacks(env["log"])["you.com"] == "YDC_API_KEY not set"
    assert env["http"].calls == [] and env["stored"] == []
    C.Case.model_validate(out)


def test_fallback_when_you_com_fails(env, monkeypatch):
    monkeypatch.setattr(news.httpx, "post", FakeHTTP(status=500))
    ctx = api.enrich(CASE)["context"]
    reason = fallbacks(env["log"])["you.com"]
    assert ctx["news_source"] == "fixture" and "You.com search failed" in reason
    assert "POST:" in reason and "GET:" in reason  # both endpoints tried


def test_get_endpoint_used_when_post_fails(env, monkeypatch):
    monkeypatch.setattr(news.httpx, "post", FakeHTTP(status=500))
    get = FakeHTTP(payload={"results": {"news": web(4)["results"]["web"]}})
    monkeypatch.setattr(news.httpx, "get", get)
    ctx = api.enrich(CASE)["context"]
    assert ctx["news_source"] == "you.com" and len(ctx["news"]) == 3
    assert get.calls[0]["url"] == "https://api.you.com/v1/search"
    assert get.calls[0]["headers"] == {"X-API-Key": "test-key"}
    assert get.calls[0]["params"]["query"].startswith('"office supplies" industry demand ')
    assert news.last_endpoint["used"] == "GET api.you.com/v1/search"


def test_legacy_hits_shape_is_read():
    assert news._items({"hits": [{"title": "T", "url": "https://x", "age": "2026-12-01"}]}) == [
        {"title": "T", "url": "https://x", "published": "2026-12-01"}]


def test_fallback_when_no_results(env, monkeypatch):
    monkeypatch.setattr(news.httpx, "post", FakeHTTP(payload={"results": {"web": []}}))
    assert api.enrich(CASE)["context"]["news_source"] == "fixture"


def test_industry_query_for_customer_without_news_query(env):
    out = api.enrich(CASE)
    call = env["http"].calls[0]
    assert call["url"] == "https://ydc-index.io/v1/search" and call["headers"]["X-API-Key"] == "test-key"
    assert call["json"]["query"].startswith('"office supplies" industry demand ')
    assert "to" in call["json"]["freshness"]  # last-14-days window
    ctx = out["context"]
    assert ctx["news_source"] == "you.com" and len(ctx["news"]) == 3
    assert all(n["kind"] == "industry" and n["source"] == "you.com" for n in ctx["news"])
    assert ctx["news"][0] == {"title": "Story 1", "url": "https://news.example/1", "published": "2026-12-01",
                              "source": "you.com", "kind": "industry"}
    assert len(env["stored"]) == 3 and env["stored"][0]["query"] == call["json"]["query"]
    C.Case.model_validate(out)


def test_never_queries_acme_corp(env, monkeypatch):
    api.enrich(CASE)
    # even if someone puts the fictional name in news_query, the fictional flag wins
    monkeypatch.setattr(api, "profiles", lambda: {"C-0042": {"fictional": True, "industry": "office supplies",
                                                             "news_query": "Acme Corp"}})
    monkeypatch.setattr(news, "_cache", {})
    api.enrich(CASE)
    # a customer with no profile and no industry: no search at all, never by name
    stranger = copy.deepcopy(CASE)
    stranger["customer"]["id"] = "C-9999"
    api.enrich(stranger)
    queries = [c["json"]["query"] for c in env["http"].calls]
    assert len(queries) == 2 and all("acme" not in q.lower() for q in queries)
    assert "no news_query or industry" in [p["reason"] for t, p in env["log"] if t == "fallback_used"][-2]


def test_real_company_uses_its_news_query(env, monkeypatch):
    monkeypatch.setattr(api, "profiles", lambda: {"C-0042": {"fictional": False, "news_query": "Staples office supplies"}})
    ctx = api.enrich(CASE)["context"]
    assert env["http"].calls[0]["json"]["query"] == "Staples office supplies"
    assert all(n["kind"] == "company" for n in ctx["news"])


def test_cache_hit_within_10_minutes(env, monkeypatch):
    now = [1000.0]
    monkeypatch.setattr(news, "_clock", lambda: now[0])
    first = api.enrich(CASE)["context"]["news"]
    now[0] += 599
    assert api.enrich(CASE)["context"]["news"] == first
    assert len(env["http"].calls) == 1 and len(env["stored"]) == 3  # no new search, no duplicate inserts
    now[0] += 2  # past 10 minutes
    api.enrich(CASE)
    assert len(env["http"].calls) == 2


def test_no_live_calls_under_pytest_by_default(env, monkeypatch):
    monkeypatch.delenv("CONTEXT_LIVE_IN_TESTS")
    remembered = []
    monkeypatch.setattr(memory, "remember", lambda cid, fact: remembered.append(fact))
    ctx = api.enrich(CASE)["context"]
    api.remember("C-0042", "a test fact")
    assert ctx["news_source"] == "fixture" and ctx["memory_source"] == "fixture"
    assert env["http"].calls == [] and remembered == []
    assert "off under pytest" in fallbacks(env["log"])["you.com"]


# ---------- memory

def test_memory_fallback_when_cognee_not_configured(env):
    ctx = api.enrich(CASE)["context"]
    assert ctx["memory_source"] == "fixture" and ctx["memory"] == CASE["context"]["memory"]
    assert "Cognee not configured" in fallbacks(env["log"])["cognee"]


def test_memory_from_cognee(env, monkeypatch):
    monkeypatch.setattr(memory, "recall", lambda cid: [f"fact about {cid}"])
    ctx = api.enrich(CASE)["context"]
    assert ctx["memory_source"] == "cognee" and ctx["memory"] == ["fact about C-0042"]
    assert "cognee" not in fallbacks(env["log"])


def test_cognee_result_texts_are_split_into_facts():
    class Entry:
        def model_dump(self):
            return {"source": "graph", "search_result": [{"text": "fact one\nfact two"}, {"text": "fact one"}]}
    assert memory._texts([Entry(), "fact three"]) == ["fact one", "fact two", "fact three"]


def test_remember_no_op_when_mocked_and_never_raises(env, monkeypatch):
    called = []
    monkeypatch.setattr(memory, "remember", lambda cid, fact: called.append(fact))
    monkeypatch.setenv("MOCK_CONTEXT", "1")
    api.remember("C-0042", "x")
    assert called == []
    monkeypatch.setenv("MOCK_CONTEXT", "0")
    api.remember("C-0042", "paid installment 1 on time")
    assert called == ["paid installment 1 on time"]


def test_remember_unconfigured_logs_fallback(env):
    api.remember("C-0042", "x")  # Cognee keys unset: logged, not raised
    assert "Cognee not configured" in fallbacks(env["log"])["cognee"]


# ---------- dataset facts

def write_csv(path, customers):
    cols = ["countryCode", "customerID", "invoiceNumber", "InvoiceDate", "InvoiceAmount", "Disputed",
            "SettledDate", "DaysLate"]
    lines = [",".join(cols)]
    k = 0
    for cid, n in customers:
        for j in range(n):
            k += 1
            lines.append(f"391,{cid},{1000 + k},2013-01-{1 + j % 28:02d},{100 + j}.5,{'Yes' if j < 2 else 'No'},"
                         f"2013-02-{1 + j % 28:02d},{j % 4}")
    path.write_text("\n".join(lines) + "\n")


def test_pick_first_customer_with_about_30_invoices(tmp_path):
    p = tmp_path / "ar_train.csv"
    write_csv(p, [("A-1", 10), ("B-2", 31), ("C-3", 30)])
    groups = memory.by_customer(memory.load_rows(p))
    assert memory.pick_customer(groups) == "B-2"
    write_csv(p, [("A-1", 10), ("B-2", 50)])
    assert memory.pick_customer(memory.by_customer(memory.load_rows(p))) == "A-1"  # closest to 30


def test_seed_facts_are_computed_from_the_data(tmp_path, monkeypatch):
    p = tmp_path / "ar_train.csv"
    write_csv(p, [("A-1", 10), ("B-2", 31)])
    monkeypatch.setattr(api, "profiles", lambda: {"C-0042": {"dataset_customer": None}})
    r = api.seed_from_dataset(p, store=False)
    assert r["mapping"]["C-0042"] == {"dataset_customer": "B-2", "n_invoices": 31, "auto_picked": True}
    f = r["facts"]["C-0042"]
    avg = sum(j % 4 for j in range(31)) / 31
    assert f[0].startswith(f"31 past invoices; paid on average {avg:.1f} days late")
    assert f[1].startswith("2 of 31 invoices disputed") and len(f) == 5
    assert all("IBM sample AR data" in x for x in f) and not r["stored"]


# ---------- mock mode + endpoint

def test_mock_mode_returns_fixture_context(monkeypatch):
    monkeypatch.setenv("MOCK_CONTEXT", "1")
    case = copy.deepcopy(CASE)
    case["context"] = {"news": [], "memory": []}
    assert api.enrich(case)["context"] == fixtures.load("case")["context"]


def test_enrich_endpoint(env):
    r = client.post("/context/enrich", json={"case": CASE})
    assert r.status_code == 200 and r.json()["context"]["news_source"] == "you.com"



def test_acme_fixture_history_matches_its_dataset_customer():
    """The Acme fixture's history is IBM sample customer 4640-FGEJI, computed from ar_train.csv."""
    if not memory.TRAIN_CSV.exists():
        pytest.skip("data/ar_train.csv not present (run notebooks/data_split.py)")
    dc = api.profiles()["C-0042"]["dataset_customer"]
    inv = memory.by_customer(memory.load_rows())[dc]
    late = [float(i["DaysLate"]) for i in inv]
    assert CASE["customer"]["history"] == {
        "invoices": len(inv),
        "avg_days_late": round(sum(late) / len(inv), 1),
        "disputes": sum(1 for i in inv if i["Disputed"].strip().lower() == "yes"),
    }
