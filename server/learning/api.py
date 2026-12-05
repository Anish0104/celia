"""Learning loop. Owner: Juvana.

POST /outcomes     score a forecast against what happened -> update trust -> remember the fact
POST /preferences  store pairwise choices (chosen beats each rejected)
rerank()           reorder near-tied ideas by learned taste (Navneet's decide calls it)

Rejections (preferences) never touch trust. Only scored forecasts do.
"""
from __future__ import annotations

from pydantic import ValidationError

from shared import contracts as C
from shared import fixtures
from shared.config import mocked
from server.learning import prefs as P
from server.reader.util import append_jsonl, fallback, log, new_id, now_iso, read_json, read_jsonl, write_json

ACTOR = "learning"
BAND_CENTS = 100_000  # only ideas within $1,000 of the best max regret may be reordered
OUTCOMES_FILE = "outcomes.jsonl"
PREFS_FILE = "preferences.jsonl"
IDEA_CACHE = "idea_cache.json"


class LearningError(Exception):
    def __init__(self, body: dict, status: int = 422):
        super().__init__(body.get("error"))
        self.body, self.status = body, status


# ---------- outcomes
def _case(case_id: str) -> dict | None:
    from server.reader.api import find_case
    return find_case(case_id)


def score_outcome(outcome: dict) -> dict:
    """brier = (p - y)^2, store, update trust, log events, context.remember. Returns Outcome + Trust."""
    if mocked("learning"):
        return {"outcome": fixtures.load("outcome"), "trust": fixtures.load("trust")}
    try:
        o = C.Outcome.model_validate({**outcome, "brier": None}).model_dump()
    except ValidationError as e:
        raise LearningError({"error": "invalid_outcome", "detail": e.errors(include_url=False,
                                                                           include_context=False)})
    from server.trust import engine
    p, paid = float(o["forecast"]["p_on_time"]), bool(o["actual"]["paid_on_time"])
    if not 0.0 <= p <= 1.0:
        raise LearningError({"error": "invalid_outcome", "detail": "p_on_time must be in [0, 1]"})
    o["brier"] = engine.brier(p, paid)
    o["outcome_id"] = o.get("outcome_id") or new_id("out")
    o["scored_at"] = now_iso()

    # weight comes from OUR record of the invoice, not from the outcome body
    case = _case(o["case_id"])
    if case:
        amount = int(case["invoice"]["amount_cents"])
    else:
        amount = int(o["actual"]["recovered_cents"])
        fallback(o["case_id"], ACTOR, {"component": "learning.amount",
                                       "reason": "case not found; trust weight uses recovered_cents"})

    append_jsonl(OUTCOMES_FILE, o)
    log("outcome_scored", o["case_id"], ACTOR, o)

    if mocked("trust"):
        trust = fixtures.load("trust")
    else:
        from server.trust import api as trust_api
        trust, _ = trust_api.record_outcome(p, paid, amount, o["case_id"], o["actual"].get("settled_date"))

    if case:
        on_time = "on time" if paid else "late"
        fact = (f"{case['invoice']['id']}: forecast {p:.0%} on-time; paid {on_time}"
                f" (settled {o['actual']['settled_date']}, source {o['source']})")
        try:
            from server.context import api as context
            context.remember(case["customer"]["id"], fact)
        except Exception as e:  # noqa: BLE001
            fallback(o["case_id"], ACTOR, {"component": "context.remember",
                                           "reason": f"{e.__class__.__name__}: {str(e)[:160]}"})
    return {"outcome": o, "trust": trust}


# ---------- preferences
def _idea_cache() -> dict:
    return read_json(IDEA_CACHE, {}) or {}


def _lookup_idea(idea_id: str, given: dict, cache: dict) -> tuple[dict, str] | None:
    """(description, bucket) for an idea id, from the request, the rerank cache, or the decision fixture."""
    if idea_id in given:
        return P.describe(given[idea_id]["idea"]), given[idea_id]["bucket"]
    if idea_id in cache:
        return cache[idea_id]["desc"], cache[idea_id]["bucket"]
    for idea in fixtures.load("decision")["ideas"]:
        if idea["idea_id"] == idea_id:
            return P.describe(idea), P.bucket(fixtures.load("case")["customer"]["years_as_customer"])
    return None


def add_preference(pref: dict) -> dict:
    if mocked("learning"):
        return {"ok": True}
    try:
        C.Preference.model_validate(pref)
    except ValidationError as e:
        raise LearningError({"error": "invalid_preference",
                             "detail": e.errors(include_url=False, include_context=False)})
    # optional extra: the ideas themselves, so features are known even if rerank never saw them
    b = P.bucket(pref.get("years_as_customer"))
    given = {i["idea_id"]: {"idea": i, "bucket": b} for i in pref.get("ideas") or [] if "idea_id" in i}
    cache = _idea_cache()
    chosen = _lookup_idea(pref["chosen"], given, cache)
    pairs, unknown = [], []
    for rid in pref["rejected"]:
        rej = _lookup_idea(rid, given, cache)
        if chosen and rej:
            pairs.append({"bucket": chosen[1], "chosen": chosen[0], "rejected": rej[0]})
        else:
            unknown.append(rid)
    if chosen is None:
        unknown.insert(0, pref["chosen"])
    record = {k: v for k, v in pref.items() if k != "ideas"}
    append_jsonl(PREFS_FILE, {**record, "pairs": pairs, "stored_at": now_iso()})
    return {"ok": True, "pairs_learned": len(pairs), "unknown_ideas": unknown}


def _all_pairs() -> list[dict]:
    live = [pair for rec in read_jsonl(PREFS_FILE) for pair in rec.get("pairs", [])]
    return [{"bucket": s["bucket"], "chosen": s["chosen"], "rejected": s["rejected"]} for s in P.SEED] + live


# ---------- rerank
def rerank(ideas: list, case: dict) -> list:
    """Reorder only ideas within $1,000 of the best max regret. Never change numbers, policy or needs_human.

    Returns a new list holding the SAME idea objects (unmodified); only their order can differ.
    """
    if mocked("learning"):
        return ideas
    ideas = list(ideas)
    years = ((case or {}).get("customer") or {}).get("years_as_customer")
    b = P.bucket(years)
    try:  # remember features so later approve/reject clicks can be learned from
        cache = _idea_cache()
        for i in ideas:
            if isinstance(i, dict) and i.get("idea_id"):
                cache[i["idea_id"]] = {"desc": P.describe(i), "bucket": b}
        write_json(IDEA_CACHE, cache)
    except Exception:  # noqa: BLE001 - caching must never break a decision
        pass

    def regret(i):
        sim = i.get("sim") if isinstance(i, dict) else None
        return sim.get("max_regret_cents") if isinstance(sim, dict) else None

    def allowed(i):
        pol = i.get("policy") if isinstance(i, dict) else None
        return not (isinstance(pol, dict) and pol.get("allowed") is False)

    regrets = [regret(i) for i in ideas]
    eligible = [k for k, i in enumerate(ideas) if regrets[k] is not None and allowed(i)]
    if len(eligible) < 2:
        return ideas
    best = min(regrets[k] for k in eligible)
    band = [k for k in eligible if regrets[k] <= best + BAND_CENTS]
    if len(band) < 2:
        return ideas
    w = P.fit(_all_pairs())
    order = sorted(band, key=lambda k: (-round(P.score(w, ideas[k], b), 9), k))
    out = list(ideas)
    for slot, k in zip(sorted(band), order):
        out[slot] = ideas[k]
    return out


def explain_rerank(ideas: list, case: dict) -> dict:
    """For the UI/debugging: scores of each idea under the current preference model."""
    b = P.bucket(((case or {}).get("customer") or {}).get("years_as_customer"))
    w = P.fit(_all_pairs())
    return {"bucket": b, "scores": {i.get("idea_id"): round(P.score(w, i, b), 4) for i in ideas},
            "n_pairs": len(_all_pairs()), "seed_pairs": len(P.SEED)}



# ---------- demo reset
def demo_reset(replay_steps: int | None = None, stop_at_pending_promotion: bool = False,
               promotion_tier: int | None = None) -> dict:
    """One call before a rehearsal or the live demo: clear Juvana's runtime state, then set trust.

    Clears: stored cases + raw emails, scored outcomes, live preferences, the rerank idea cache,
            call-scene scans and voice turns.
    Keeps:  the 4 scripted seed preferences (in code), the dataset, the backtest cache.
    Trust:  re-seeded from the replay if replay_steps is given, else fresh ($5,000).
    The ledger is never touched (it is append-only and owned by the ledger module).
    """
    import shutil
    from server.reader.util import state_dir
    d = state_dir()
    cleared = []
    from server.reader.call import CALLS_FILE, reset_calls
    reset_calls()
    for name in ("cases.json", OUTCOMES_FILE, PREFS_FILE, IDEA_CACHE, CALLS_FILE):
        if (d / name).exists():
            (d / name).unlink()
            cleared.append(name)
    if (d / "raw").exists():
        shutil.rmtree(d / "raw")
        cleared.append("raw/")

    from server.trust import api as trust_api
    if mocked("trust"):
        trust = fixtures.load("trust")
    elif replay_steps is None:
        trust = trust_api.reset()
    else:
        trust = trust_api.seed(replay_steps, stop_at_pending_promotion, promotion_tier)
    log("trust_changed", None, ACTOR, {"event": "demo_reset", "cleared": cleared,
                                       "replay_steps": replay_steps,
                                       "stop_at_pending_promotion": stop_at_pending_promotion,
                                       "limit_after_cents": trust["limit_cents"]})
    return {"ok": True, "cleared": cleared, "trust": trust}
