"""Trust engine. Owner: Juvana. Math lives in engine.py; this file holds live state + logging.

Live state persists in data/trust_state.json (MV_STATE_DIR in tests) so a restart keeps it.
"""
from __future__ import annotations

import threading

from shared import fixtures
from shared.config import mocked
from server.reader.util import log, now_iso, read_json, write_json
from server.trust import engine

STATE_FILE = "trust_state.json"
ACTOR = "trust"
_lock = threading.Lock()


class TrustError(Exception):
    def __init__(self, msg: str, status: int = 409):
        super().__init__(msg)
        self.status = status


def load_state() -> dict:
    return read_json(STATE_FILE) or engine.fresh()


def save_state(state: dict) -> None:
    write_json(STATE_FILE, state)


def _log_all(events: list[dict], case_id: str | None) -> None:
    for e in events:
        log(e["type"], case_id, ACTOR, e["payload"])


def current() -> dict:
    """Current Trust (limit from Beta lower bound x halvings, capped by approved tier). Stub: $20,000."""
    if mocked("trust"):
        return fixtures.load("trust")
    return engine.to_trust(load_state())


def record_outcome(p_on_time: float, paid_on_time: bool, amount_cents: int, case_id: str | None = None,
                   t: str | None = None) -> tuple[dict, list[dict]]:
    """Apply one scored outcome to live trust. Returns (Trust, events). Called by the learning loop."""
    with _lock:
        state, events = engine.apply_outcome(load_state(), p_on_time, paid_on_time, amount_cents, t or now_iso())
        save_state(state)
    _log_all(events, case_id)
    return engine.to_trust(state), events


def approve_promotion() -> dict:
    if mocked("trust"):
        return fixtures.load("trust")
    with _lock:
        state = load_state()
        if not state.get("pending_promotion"):
            raise TrustError("no promotion is pending")
        state, events = engine.approve_promotion(state, now_iso())
        save_state(state)
    _log_all(events, None)
    return engine.to_trust(state)


def seed(replay_steps: int, stop_at_pending_promotion: bool = False, promotion_tier: int | None = None) -> dict:
    """Set live trust to the backtest replay's state after `replay_steps` outcomes (demo setup).
    With stop_at_pending_promotion, stop at the next promotion request and leave it pending."""
    if mocked("trust"):
        return fixtures.load("trust")
    from server.backtest import api as backtest
    state = backtest.state_after(replay_steps, stop_at_pending_promotion, promotion_tier)
    with _lock:
        save_state(state)
    log("trust_changed", None, ACTOR, {"event": "seeded_from_replay", **state["seeded_from"],
                                       "limit_after_cents": engine.limit_cents(state)})
    if state.get("pending_promotion"):
        log("promotion_requested", None, ACTOR, {**state["pending_promotion"], "seeded_from_replay": True})
    return engine.to_trust(state)


def reset() -> dict:
    """Fresh state (alpha = beta = 1). For demos and tests."""
    with _lock:
        save_state(engine.fresh())
    log("trust_changed", None, ACTOR, {"event": "reset", "limit_after_cents": engine.limit_cents(engine.fresh())})
    return engine.to_trust(engine.fresh())
