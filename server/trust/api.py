"""trust module. Owner: Juvana."""
from shared import fixtures
from shared.config import mocked
from server.common import todo


def current() -> dict:
    """Current Trust (limit from Beta lower bound x halvings). Stub: $20,000 limit."""
    if mocked("trust"):
        return fixtures.load("trust")
    todo("Juvana", "Beta posterior, lower 10th percentile, halvings, promotions")


def approve_promotion() -> dict:
    if mocked("trust"):
        return fixtures.load("trust")
    todo("Juvana", "approve pending promotion")


def seed(replay_steps: int) -> dict:
    """Set live trust to the backtest replay's state after `replay_steps` outcomes (demo setup)."""
    if mocked("trust"):
        return fixtures.load("trust")
    todo("Juvana", "seed live trust state from backtest replay")
