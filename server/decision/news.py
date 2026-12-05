"""News that changes the default-risk assumption. A fixed, visible rule (no model, no generated numbers):
recent news whose title or snippet names clear financial distress raises the default-risk range of the
grid of worlds by NEWS_RISK_MULTIPLIER. Everything else leaves the decision as it was.
"""
from __future__ import annotations

import re
from datetime import date, datetime, timedelta

from server.decision import assumptions as A

DISTRESS = re.compile(
    r"\b(lay ?offs?|laid off|job cuts|cuts? \d+ jobs|bankrupt\w*|chapter (?:7|11)|insolven\w*|"
    r"receivership|liquidat\w*|default(?:s|ed)? on|missed (?:a )?(?:debt |loan |interest )?payments?|"
    r"going concern|credit (?:rating )?downgrade|downgraded|cash crunch|liquidity (?:crisis|crunch)|"
    r"restructuring|fraud|sec investigation|delist\w*|plant closures?|shuts? down)\b", re.IGNORECASE)


def _published(doc: dict) -> date | None:
    for k in ("published", "fetched_at", "inserted_at"):
        v = str(doc.get(k) or "")[:10]
        try:
            return datetime.strptime(v, "%Y-%m-%d").date()
        except ValueError:
            continue
    return None


def key(doc: dict) -> str:
    return (doc.get("url") or doc.get("title") or "").strip().lower()


def merge(*lists) -> list[dict]:
    out, seen = [], set()
    for lst in lists:
        for d in lst or []:
            k = key(d)
            if k and k not in seen:
                seen.add(k)
                out.append(d)
    return out


def risk_signals(news: list[dict], as_of: date) -> list[dict]:
    """News items from the last NEWS_WINDOW_DAYS that match the distress rule."""
    out = []
    for d in news:
        pub = _published(d)
        if pub is not None and pub < as_of - timedelta(days=A.NEWS_WINDOW_DAYS):
            continue
        text = f"{d.get('title') or ''} {d.get('snippet') or d.get('description') or ''}"
        m = DISTRESS.search(text)
        if m:
            out.append({"title": d.get("title"), "url": d.get("url"), "published": d.get("published"),
                        "source": d.get("source"), "matched": m.group(0).lower(),
                        "label": d.get("label")})
    return out


def p_levels(signals: list[dict]) -> list[float]:
    if not signals:
        return list(A.P_DEFAULT)
    return [round(min(p * A.NEWS_RISK_MULTIPLIER, A.P_DEFAULT_CAP), 4) for p in A.P_DEFAULT]
