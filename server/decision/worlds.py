"""Grid of worlds, regret, minimax-regret winner, abstain and the key question.

regret(idea, world) = best value in that world - the idea's value. Winner = the ALLOWED idea with the
smallest maximum regret. Disallowed ideas are shown (with numbers) but can never win.
"""
from __future__ import annotations

import itertools

import numpy as np

from server.decision import assumptions as A
from server.decision import simulate as S

DIMS = ("p_default", "response_effect", "r")


def grid(assumptions: dict | None = None, p_levels: list[float] | None = None) -> list[dict]:
    """The worlds to score. Each override in `assumptions` fixes that dimension (the slider).
    `p_levels` replaces the default-risk levels (news can raise them)."""
    a = assumptions or {}
    ps = [float(a["p_default"])] if a.get("p_default") is not None else (p_levels or A.P_DEFAULT)
    es = [a["response_effect"]] if a.get("response_effect") in A.EFFECT else A.RESPONSE_EFFECT
    rs = [float(a["r"])] if a.get("r") is not None else A.COST_OF_CAPITAL
    return [{"p_default": p, "response_effect": e, "r": r} for p, e, r in itertools.product(ps, es, rs)]


class Scorer:
    """Caches each idea's flows per response level so many worlds are cheap to score."""

    def __init__(self, ideas: list[dict], d: S.Draws, case: dict, as_of):
        self.ideas, self.d = ideas, d
        self.flows = {(i["idea_id"], e): S.flows(i, e, d, case, as_of) for i in ideas for e in A.EFFECT}

    def values(self, worlds: list[dict]) -> np.ndarray:
        """Mean present value, shape (ideas, worlds)."""
        return np.array([[S.value(self.flows[(i["idea_id"], w["response_effect"])], self.d,
                                  w["p_default"], w["r"]).mean() for w in worlds] for i in self.ideas])

    def recovered(self, idea: dict, worlds: list[dict]) -> np.ndarray:
        return np.concatenate([S.recovered(self.flows[(idea["idea_id"], w["response_effect"])], self.d,
                                           w["p_default"]) for w in worlds])


def minimax(values: np.ndarray, allowed: list[bool]) -> tuple[np.ndarray, int | None]:
    """(max regret per idea, index of the winner or None). Regret is against the best ALLOWED idea:
    a blocked idea is not an option we could have taken."""
    ok = np.array(allowed, bool)
    if not ok.any():
        return np.full(values.shape[0], np.nan), None
    best = values[ok].max(0)
    max_regret = (best[None, :] - values).max(1)
    cand = np.where(ok)[0]
    return max_regret, int(cand[np.argmin(max_regret[cand])])


def winner_for(scorer: Scorer, allowed: list[bool], worlds: list[dict]) -> int | None:
    return minimax(scorer.values(worlds), allowed)[1]


def key_question(scorer: Scorer, allowed: list[bool], base: dict | None = None) -> dict | None:
    """Which assumption flips the winner, and where. Found by computation, never by the model.
    Checks p_default first (finely, 0-40%), then response_effect and r (at their grid levels)."""
    base = base or {}
    ids = [i["idea_id"] for i in scorer.ideas]

    def w_at(**fix):
        return winner_for(scorer, allowed, grid({**{k: v for k, v in base.items() if k not in fix}, **fix}))

    # p_default: scan from survives (0%) to likely bust (40%)
    ps = np.round(np.arange(0.0, 0.4001, 0.005), 3)
    ws = [w_at(p_default=float(p)) for p in ps]
    for j in range(1, len(ps)):
        if ws[j] != ws[0] and ws[j] is not None and ws[0] is not None:
            return {"assumption": "p_default", "if_yes": ids[ws[0]], "if_no": ids[ws[j]],
                    "flips_at": float(ps[j]), "yes_means": f"default risk below {ps[j]:.1%}"}
    lv = {e: w_at(response_effect=e) for e in A.RESPONSE_EFFECT}
    if len({v for v in lv.values() if v is not None}) > 1:
        return {"assumption": "response_effect", "if_yes": ids[lv["high"]], "if_no": ids[lv["low"]],
                "flips_at": next(e for e in A.RESPONSE_EFFECT if lv[e] == lv["high"]),
                "yes_means": "the customer responds quickly to an offer"}
    rv = {r: w_at(r=r) for r in (0.02, 0.05, 0.10, 0.20)}
    if len({v for v in rv.values() if v is not None}) > 1:
        lo = min(rv)
        flip = next(r for r in sorted(rv) if rv[r] != rv[lo])
        return {"assumption": "r", "if_yes": ids[rv[flip]], "if_no": ids[rv[lo]], "flips_at": flip,
                "yes_means": f"cash is worth more than {flip:.0%} a year to us"}
    return None
