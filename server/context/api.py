"""context module. Owner: Anish."""
from shared import fixtures
from shared.config import mocked
from server.common import todo


def enrich(case: dict) -> dict:
    """Add You.com news + Cognee memory to case['context']. Stub: fixture context."""
    if mocked("context"):
        out = dict(case)
        out["context"] = fixtures.load("case")["context"]
        return out
    todo("Anish", "You.com search + ledger.insert_news + Cognee recall")


def remember(customer_id: str, fact: str) -> None:
    """Store a fact in Cognee. Stub: no-op."""
    if mocked("context"):
        return None
    todo("Anish", "Cognee remember")
