"""learning module. Owner: Juvana."""
from shared import fixtures
from shared.config import mocked
from server.common import todo


def score_outcome(outcome: dict) -> dict:
    """brier = (p - y)^2, store, update trust, log events, context.remember. Returns Outcome + Trust."""
    if mocked("learning"):
        return {"outcome": fixtures.load("outcome"), "trust": fixtures.load("trust")}
    todo("Juvana", "score outcome and update trust")


def add_preference(pref: dict) -> dict:
    if mocked("learning"):
        return {"ok": True}
    todo("Juvana", "store pairwise preference")


def rerank(ideas: list, case: dict) -> list:
    """Reorder only near-tied ideas. Never change numbers or policy. Stub: identity."""
    if mocked("learning"):
        return ideas
    todo("Juvana", "Bradley-Terry rerank within $1,000 of best max regret")
