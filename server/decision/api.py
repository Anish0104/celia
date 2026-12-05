"""decision module. Owner: Navneet."""
from typing import Optional

from shared import fixtures
from shared.config import mocked
from server.common import todo


def decide(case: dict, assumptions: Optional[dict] = None) -> dict:
    """Ideas -> 1,000 futures each x 18 worlds -> min max-regret winner or abstain. See docs/agents/NAVNEET.md."""
    if mocked("decision"):
        if assumptions and assumptions.get("p_default", 0) >= 0.1:
            return fixtures.load("decision_abstain")
        return fixtures.load("decision")
    todo("Navneet", "survival model + Monte Carlo + grid of worlds + minimax regret")
