"""backtest module. Owner: Juvana."""
from server.common import todo


def run() -> dict:
    """Date-ordered replay on ar_test.csv -> steps, Brier, calibration, coverage. Cache to data/backtest.json."""
    todo("Juvana", "backtest on held-out split")
