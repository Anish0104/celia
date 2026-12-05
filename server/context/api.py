"""context module. Owner: Anish.

enrich(case) adds news (You.com) and memory (Cognee) to case["context"]. Each part falls back to
the fixture context on its own when its sponsor tool is missing or fails, logs fallback_used, and
says where it came from in context["news_source"] / context["memory_source"] so the UI never labels
fixture text as You.com or Cognee.
"""
import copy
import json
import os
from datetime import datetime, timezone
from pathlib import Path

from shared import events, fixtures
from shared.config import mocked
from server.context import memory, news

PROFILES_FILE = Path(__file__).parent / "customers.json"


def profiles() -> dict:
    return json.loads(PROFILES_FILE.read_text())


def profile_for(customer: dict) -> dict:
    return profiles().get(customer.get("id"), {})


def _offline_reason() -> str | None:
    """Under pytest, never call You.com or Cognee for real: a test run must not spend credits or
    write test facts into the demo's Cognee memory. Tests that fake the network opt in."""
    if os.getenv("PYTEST_CURRENT_TEST") and os.getenv("CONTEXT_LIVE_IN_TESTS") != "1":
        return "live sponsor calls are off under pytest (CONTEXT_LIVE_IN_TESTS=1 to allow)"
    return None


def _fallback(case: dict, component: str, reason: str) -> None:
    events.log_event("fallback_used", case.get("case_id"), "context",
                     {"component": component, "reason": reason, "used": "fixture"})


def _fixture_context() -> dict:
    return fixtures.load("case")["context"]


def _news(case: dict) -> tuple[list[dict], str]:
    customer = case.get("customer") or {}
    try:
        if reason := _offline_reason():
            raise news.NewsUnavailable(reason)
        items, fresh, query = news.fetch(customer, profile_for(customer))
    except news.NewsUnavailable as e:
        _fallback(case, "you.com", str(e))
        return [{**n, "source": "fixture"} for n in _fixture_context()["news"]], "fixture"
    if fresh:  # store each new item once; cache hits were stored when first fetched
        fetched_at = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
        for item in items:
            events.insert_news({**item, "query": query, "customer_id": customer.get("id"),
                                "case_id": case.get("case_id"), "fetched_at": fetched_at})
    return items, "you.com"


def _memory(case: dict) -> tuple[list[str], str]:
    try:
        if reason := _offline_reason():
            raise memory.MemoryUnavailable(reason)
        return memory.recall((case.get("customer") or {}).get("id", "")), "cognee"
    except memory.MemoryUnavailable as e:
        _fallback(case, "cognee", str(e))
        return list(_fixture_context()["memory"]), "fixture"


def enrich(case: dict) -> dict:
    """Add You.com news + Cognee memory to case['context']. Stub: fixture context."""
    if mocked("context"):
        out = dict(case)
        out["context"] = fixtures.load("case")["context"]
        return out
    out = copy.deepcopy(case)
    news_items, news_source = _news(out)
    facts, memory_source = _memory(out)
    out["context"] = {**(out.get("context") or {}), "news": news_items, "memory": facts,
                      "news_source": news_source, "memory_source": memory_source}
    return out


def recall(customer_id: str) -> list[str]:
    """Short facts about a customer from Cognee (raises memory.MemoryUnavailable)."""
    return memory.recall(customer_id)


def remember(customer_id: str, fact: str) -> None:
    """Store a fact in Cognee. Stub: no-op. Never raises: a memory write must not break an outcome."""
    if mocked("context"):
        return None
    try:
        if reason := _offline_reason():
            raise memory.MemoryUnavailable(reason)
        memory.remember(customer_id, fact)
    except memory.MemoryUnavailable as e:
        events.log_event("fallback_used", None, "context",
                         {"component": "cognee", "reason": str(e), "used": "none (fact not stored)",
                          "customer_id": customer_id})


def seed_from_dataset(path=memory.TRAIN_CSV, store: bool = True) -> dict:
    """Build per-customer facts from data/ar_train.csv and store them in Cognee. Storing RESETS each
    customer's Cognee dataset first, so re-running gives exactly the dataset facts."""
    return memory.seed_from_dataset(profiles(), Path(path), store=store)
