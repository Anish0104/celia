"""You.com news for a case. Owner: Anish.

Honesty rule: a FICTIONAL customer's name is never searched (a search for "Acme Corp" returns a
real company). We search a real company only when its profile has an explicit news_query, and
otherwise search the customer's industry and label each item kind="industry".

Endpoint: POST https://ydc-index.io/v1/search (You.com's documented Search API; the GET form is
legacy). Results are cached per query for 10 minutes so refreshing the demo does not spend credits.
"""
import os
import time
from datetime import date, timedelta

import httpx

YOU_URL = "https://ydc-index.io/v1/search"
TTL_SECONDS = 600
TOP_N = 3
FRESH_DAYS = 14

_cache: dict[str, tuple[float, list[dict]]] = {}  # query -> (expires_at, items)
_clock = time.monotonic  # tests replace this


class NewsUnavailable(Exception):
    """No key, no query, or You.com failed. The caller falls back to fixture news."""


def query_for(customer: dict, profile: dict, today: date | None = None) -> tuple[str, str]:
    """(query, kind). Never the name of a fictional customer, and never a name we did not choose."""
    today = today or date.today()
    if profile.get("news_query") and not profile.get("fictional"):
        return profile["news_query"], "company"
    industry = profile.get("industry") or customer.get("industry")
    if not industry:
        raise NewsUnavailable(f"no news_query or industry for customer {customer.get('id')}")
    return f"{industry} industry demand {today.strftime('%B %Y')}", "industry"


def _published(page_age) -> str:
    s = str(page_age or "")
    return s[:10] if len(s) >= 10 and s[4] == "-" else s


def _search(query: str, today: date) -> list[dict]:
    key = os.getenv("YDC_API_KEY", "").strip()
    if not key:
        raise NewsUnavailable("YDC_API_KEY not set")
    window = f"{(today - timedelta(days=FRESH_DAYS)).isoformat()}to{today.isoformat()}"
    try:
        r = httpx.post(YOU_URL, headers={"X-API-Key": key, "Content-Type": "application/json"},
                       json={"query": query, "count": 10, "freshness": window}, timeout=10)
        r.raise_for_status()
        web = (r.json().get("results") or {}).get("web") or []
    except Exception as e:  # network, HTTP status, bad JSON
        raise NewsUnavailable(f"You.com search failed: {e}")
    return [{"title": w.get("title", ""), "url": w.get("url", ""), "published": _published(w.get("page_age"))}
            for w in web if w.get("url") and w.get("title")]


def fetch(customer: dict, profile: dict, today: date | None = None) -> tuple[list[dict], bool, str]:
    """(top-3 news items, fresh, query). fresh=False means it came from the 10-minute cache."""
    today = today or date.today()
    query, kind = query_for(customer, profile, today)
    hit = _cache.get(query)
    if hit and hit[0] > _clock():
        return hit[1], False, query
    items = [{**i, "source": "you.com", "kind": kind} for i in _search(query, today)[:TOP_N]]
    if not items:
        raise NewsUnavailable(f"You.com returned no results for {query!r}")
    _cache[query] = (_clock() + TTL_SECONDS, items)
    return items, True, query
