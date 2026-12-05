"""decision module. Owner: Navneet.

decide(case): ideas -> 1,000 futures each x 18 worlds -> least-regret winner, or abstain and ask a
human. Every number comes from code. (Gemini may later propose ideas and word the explanation and
the key question; it never produces a number.)
"""
from __future__ import annotations

import uuid
from datetime import date, datetime, timezone
from typing import Optional

import numpy as np

from shared import fixtures
from shared.config import mocked
from server.decision import assumptions as A
from server.decision import ideas as I
from server.decision import model as M
from server.decision import news as N
from server.decision import simulate as S
from server.decision import worlds as W
from server.ledger import api as ledger

ACTOR = "decision"
COLLECTION = "decisions"
OPEN_CASES = "open_cases"


def _now() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def _usd(cents) -> str:
    return f"${int(round(cents)) / 100:,.0f}"


def _today() -> date:
    return datetime.now(timezone.utc).date()


def _clean_assumptions(a: Optional[dict]) -> dict:
    """Slider overrides, clamped. Unknown keys are ignored."""
    out = {}
    if not a:
        return out
    if a.get("p_default") is not None:
        out["p_default"] = float(min(max(float(a["p_default"]), 0.0), 0.5))
    if a.get("response_effect") in A.EFFECT:
        out["response_effect"] = a["response_effect"]
    if a.get("r") is not None:
        out["r"] = float(min(max(float(a["r"]), 0.0), 0.5))
    return out


def _policy(idea: dict, case: dict) -> dict:
    from server.policy import api as policy
    try:
        return policy.check(idea, case)
    except Exception as e:  # noqa: BLE001 - if policy cannot answer, the idea cannot win
        return {"allowed": False, "violations": [{"rule": "policy_unavailable", "message": str(e)[:200]}]}


def _trust() -> dict:
    from server.trust import api as trust
    try:
        return trust.current()
    except Exception:  # noqa: BLE001
        return fixtures.load("trust") | {"fallback_used": True}


def _rerank(ideas: list[dict], case: dict) -> list[dict]:
    from server.learning import api as learning
    try:
        out = learning.rerank(ideas, case)
        # guard the contract: same ideas, same numbers, only the order may change
        if sorted(id(i) for i in out) == sorted(id(i) for i in ideas):
            return out
    except Exception:  # noqa: BLE001
        pass
    return ideas


def _pay_interval(scorer: W.Scorer, idea: dict, worlds: list[dict], as_of: date, conformal=None) -> dict:
    """When the last payment arrives. With a fitted model: the simulated median widened by the split
    conformal half-width (80% target). Without: 10th-90th percentile of the simulation."""
    days = []
    for w in worlds:
        f = scorer.flows[(idea["idea_id"], w["response_effect"])]
        m = S.realized(f, scorer.d, w["p_default"])
        last = np.where(m, f.t, -1).max(1)
        days.append(last[last >= 0])
    days = np.concatenate(days) if days else np.array([])
    if days.size == 0:
        return {"lo": as_of.isoformat(), "hi": as_of.isoformat(), "coverage": 0.8, "method": "none paid"}
    from datetime import timedelta
    if conformal:
        med, q = float(np.median(days)), float(conformal["q_log"])
        lo, hi, method = med * np.exp(-q), med * np.exp(q), "split conformal (80% target) on ar_train calibration slice"
    else:
        lo, hi = np.quantile(days, [0.1, 0.9])
        method = "simulation quantiles (split conformal needs data/ar_train.csv)"
    return {"lo": (as_of + timedelta(days=int(lo))).isoformat(),
            "hi": (as_of + timedelta(days=int(np.ceil(hi)))).isoformat(),
            "coverage": float((conformal or {}).get("target", 0.8)), "method": method}


SHORT = {"payment_plan": "the payment plan", "discount": "the discount", "wait": "waiting",
         "collections": "collections", "refund_or_credit": "the credit"}


def _short(idea: dict, cap: bool = False) -> str:
    t = SHORT.get(idea["type"], idea["label"].lower())
    return t[0].upper() + t[1:] if cap else t


def _explanation(ideas_by_id: dict, winner_id, abstain_reason, kq, n_worlds: int, case: dict,
                 signals: Optional[list] = None, levels: Optional[list] = None) -> str:
    """Template with the numbers already in it (Gemini may reword it later, never the numbers)."""
    name = (case.get("customer") or {}).get("name") or "the customer"
    if winner_id:
        w = ideas_by_id[winner_id]
        s = w["sim"]
        text = (f"{w['label']} has the smallest worst-case regret ({_usd(s['max_regret_cents'])}) across "
                f"{n_worlds} worlds. It recovers {_usd(s['recovered_mean_cents'])} on average, and at least "
                f"{_usd(s['recovered_p10_cents'])} in 9 out of 10 futures.")
        if kq and kq.get("assumption") == "p_default":
            a, b = ideas_by_id[kq["if_yes"]]["label"], ideas_by_id[kq["if_no"]]["label"]
            text += (f" If {name}'s default risk is under {kq['flips_at']:.0%}, {a.lower()} is best; "
                     f"above that, {b.lower()}.")
    else:
        text = f"I'm not sure. {abstain_reason}"
        if kq and kq.get("assumption") == "p_default":
            text += f" The tipping point is about {kq['flips_at']:.0%} default risk."
    if signals:
        text += (f" News (\"{signals[-1]['title']}\") raised the default-risk range I consider to "
                 f"{min(levels):.0%}-{max(levels):.0%}.")
    return text


KQ_TEMPLATES = {
    "p_default": "Can {name} survive the next 3 months?",
    "response_effect": "Will {name} act quickly on an offer?",
    "r": "Do we need this cash soon?",
}


def decide(case: dict, assumptions: Optional[dict] = None, fast: bool = False,
           as_of: Optional[date] = None, log: bool = True, news: Optional[list] = None) -> dict:
    if mocked("decision"):
        if assumptions and assumptions.get("p_default", 0) >= 0.1:
            return fixtures.load("decision_abstain")
        return fixtures.load("decision")

    as_of = as_of or _today()
    over = _clean_assumptions(assumptions)
    n = A.N_FUTURES_FAST if fast else A.N_FUTURES
    mdl, params = M.load()
    feats = M.case_features(case, getattr(mdl, "p", None))
    d = S.draws(case, mdl, feats, as_of, n)

    ideas = I.fixed(case, as_of)
    for idea in ideas:
        idea["policy"] = _policy(idea, case)
    allowed = [bool(i["policy"].get("allowed")) for i in ideas]

    customer_id = (case.get("customer") or {}).get("id")
    all_news = N.merge((case.get("context") or {}).get("news"), ledger.news_for(customer_id), news)
    signals = N.risk_signals(all_news, as_of)
    levels = N.p_levels(signals)

    scorer = W.Scorer(ideas, d, case, as_of)
    default_worlds = W.grid(p_levels=levels)
    worlds = W.grid(over, p_levels=levels)
    values = scorer.values(worlds)
    max_regret, win = W.minimax(values, allowed)

    for k, idea in enumerate(ideas):
        rec = scorer.recovered(idea, worlds)
        idea["sim"] = {"recovered_mean_cents": int(round(rec.mean())),
                       "recovered_p10_cents": int(round(np.quantile(rec, 0.1))),
                       "recovered_p90_cents": int(round(np.quantile(rec, 0.9))),
                       "max_regret_cents": int(round(max_regret[k])) if np.isfinite(max_regret[k]) else 0,
                       "pay_interval": _pay_interval(scorer, idea, worlds, as_of, (params or {}).get("conformal"))}

    # ---- abstain rules (plain words for the screen; abstain_kind is the stable machine-readable form)
    ids = [i["idea_id"] for i in ideas]
    name = (case.get("customer") or {}).get("name") or "the customer"
    abstain_reason, abstain_kind, slider_winner = None, None, None
    base_win = W.winner_for(scorer, allowed, default_worlds) if over else win
    if win is None:
        abstain_kind = "no_allowed_idea"
        abstain_reason = "None of the options pass the rules, so a person needs to handle this."
    else:
        ok = [k for k in range(len(ideas)) if allowed[k]]
        ranked = sorted(ok, key=lambda k: max_regret[k])
        per_p = ({} if over else
                 {p: W.winner_for(scorer, allowed, W.grid({"p_default": p})) for p in levels})
        flip_ids = [w for w in dict.fromkeys(per_p.values()) if w is not None]
        if over and base_win is not None and win != base_win:
            slider_winner = ids[win]
            abstain_kind = "slider_flip"
            abstain_reason = (f"With your risk setting this is a close call. {_short(ideas[base_win], True)} is "
                              f"safer if {name} survives; {_short(ideas[win])} is safer if they don't.")
        elif len(flip_ids) > 1:
            a, b = ideas[per_p[min(per_p)]], ideas[per_p[max(per_p)]]
            abstain_kind = "flips_with_risk"
            lead = f"{name}'s news makes this a close call." if signals else "This is a close call."
            abstain_reason = (f"{lead} {_short(a, True)} is safer if they survive; "
                              f"{_short(b)} is safer if they don't.")
        elif len(ranked) > 1 and max_regret[ranked[1]] - max_regret[ranked[0]] < A.ABSTAIN_GAP_CENTS:
            abstain_kind = "near_tie"
            abstain_reason = (f"{_short(ideas[ranked[0]], True)} and {_short(ideas[ranked[1]])} come out "
                              f"within $1,000 of each other, so it's your call.")

    kq = W.key_question(scorer, allowed, {k: v for k, v in over.items() if k != "p_default"})
    if kq:
        kq["text"] = KQ_TEMPLATES[kq["assumption"]].format(name=name)
        kq["text_source"] = "template"

    ideas = _rerank(ideas, case)
    abstain = abstain_reason is not None
    winner_id = None if abstain else ids[win]
    by_id = {i["idea_id"]: i for i in ideas}

    trust = _trust()
    requested = I.total_cents(by_id[winner_id]) if winner_id else int(case["invoice"]["amount_cents"])
    needs_sig = bool(winner_id and by_id[winner_id]["policy"].get("needs_signature"))
    limit = int(trust.get("limit_cents") or 0)
    trust_check = {"limit_cents": limit, "requested_cents": requested,
                   "needs_human": bool(abstain or requested > limit or needs_sig)}

    shown = W.grid({**over, "p_default": over.get("p_default", levels[1]),
                    "response_effect": over.get("response_effect", "mid")})[0]
    preview = {i["idea_id"]: S.paths(scorer.flows[(i["idea_id"], shown["response_effect"])], d,
                                     shown["p_default"], A.PREVIEW_PATHS) for i in ideas}

    decision = {
        "decision_id": f"dec_{uuid.uuid4().hex[:8]}", "case_id": case.get("case_id"), "created_at": _now(),
        "model_version": mdl.version, "model_label": mdl.label,
        "n_futures": n, "n_worlds": len(worlds),
        "ideas": ideas, "winner_id": winner_id, "abstain": abstain, "abstain_reason": abstain_reason,
        "abstain_kind": abstain_kind,
        "explanation": _explanation(by_id, winner_id, abstain_reason, kq, len(worlds), case, signals, levels),
        "customer_id": customer_id, "risk_signals": signals, "p_default_levels": levels,
        "key_question": kq, "trust": trust_check, "futures_preview": preview,
        "assumptions": over, "worlds": worlds, "preview_world": shown,
        "slider_winner_id": slider_winner,
        "as_of": as_of.isoformat(),
    }
    if log:
        ledger.save_doc(COLLECTION, decision["decision_id"], decision)
        if customer_id and decision["case_id"]:  # the customer's open case, for news re-runs
            ledger.save_doc(OPEN_CASES, customer_id, {"case_id": decision["case_id"],
                                                     "decision_id": decision["decision_id"],
                                                     "winner_id": winner_id, "ts": decision["created_at"]})
        ledger.log_event("policy_checked", decision["case_id"], ACTOR,
                         {"decision_id": decision["decision_id"],
                          "results": {i["idea_id"]: i["policy"].get("allowed") for i in ideas}})
        ledger.log_event("decision_made", decision["case_id"], ACTOR,
                         {"decision_id": decision["decision_id"], "winner_id": winner_id, "abstain": abstain,
                          "abstain_reason": abstain_reason, "abstain_kind": abstain_kind,
                          "model_version": mdl.version,
                          "n_futures": n, "n_worlds": len(worlds), "assumptions": over})
        if trust_check["needs_human"]:
            ledger.log_event("human_asked", decision["case_id"], ACTOR,
                             {"decision_id": decision["decision_id"], **trust_check})
    return decision


def get_decision(decision_id: str) -> Optional[dict]:
    """A stored Decision (signing builds intents from it, so terms never come from the client)."""
    if mocked("decision"):
        for name in ("decision", "decision_abstain"):
            d = fixtures.load(name)
            if d["decision_id"] == decision_id:
                return d
        return None
    return ledger.load_doc(COLLECTION, decision_id)


def latest_for_customer(customer_id: str) -> Optional[dict]:
    """{case_id, decision_id, winner_id, ts} of the customer's open case, or None."""
    return ledger.load_doc(OPEN_CASES, customer_id) if customer_id else None


def p_pay_by(customer_id: str, amount_cents: int, due_date: str, as_of: Optional[date] = None) -> dict:
    """Chance the customer pays amount_cents by due_date. See promise.py."""
    from server.decision import promise
    return promise.p_pay_by(customer_id, amount_cents, due_date, as_of)
