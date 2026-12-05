"""Backtest + calibration on held-out data. Owner: Juvana.

- Forecast model fitted on data/ar_train.csv only (see model.py). Never evaluated on training rows.
- Trust-meter replay: REPLAY_N test invoices spread evenly across the test period, in date order,
  scored one by one against a FRESH trust state. Promotions are approved inside the replay (marked).
- Calibration: 5 bins over ALL test rows. Overall Brier over ALL test rows.
- Coverage of Navneet's 80% conformal interval: null until his interval is available.
Cached to data/backtest.json. Every output is labelled "replay on held-out data".
"""
from __future__ import annotations

import json

import numpy as np

from server.backtest.model import DATA
from server.trust import engine

CACHE = DATA / "backtest.json"
SEED_FILE = DATA / "demo_seed.json"
LABEL = "replay on held-out data"
REPLAY_N = 200
N_BINS = 5
DEMO_TARGET_CENTS = 2_000_000
SOURCE_NOTE = "IBM public sample accounts-receivable dataset (simulated sample data)"


def _calibration(p: np.ndarray, y: np.ndarray) -> list[dict]:
    edges = np.linspace(0, 1, N_BINS + 1)
    out = []
    for i in range(N_BINS):
        lo, hi = edges[i], edges[i + 1]
        m = (p >= lo) & ((p < hi) if i < N_BINS - 1 else (p <= hi))
        n = int(m.sum())
        out.append({"bin": f"{lo:.1f}-{hi:.1f}", "lo": round(float(lo), 2), "hi": round(float(hi), 2), "n": n,
                    "predicted": round(float(p[m].mean()), 4) if n else None,
                    "observed": round(float(y[m].mean()), 4) if n else None})
    return out


def _coverage(test, params) -> dict:
    """Share of ALL test rows whose actual days-to-settle fall inside Navneet's 80% conformal interval."""
    if params is None or "interval_lo_days" not in test:
        return {"coverage": None, "target": 0.8,
                "note": "Navneet's survival model (server/decision/model.json) is not fitted, so its conformal "
                        "interval cannot be measured. No number is reported rather than a made-up one."}
    d = test["DaysToSettle"].clip(lower=1).to_numpy()
    inside = (test["interval_lo_days"].to_numpy() <= d) & (d <= test["interval_hi_days"].to_numpy())
    return {"coverage": round(float(inside.mean()), 4), "target": params["conformal"]["target"],
            "note": f"{int(inside.sum())} of {len(d)} held-out invoices settled inside the 80% split-conformal "
                    f"interval (q_log {params['conformal']['q_log']:.3f}, calibrated on {params['conformal']['n_cal']} "
                    f"train rows)."}


def compute() -> dict:
    from server.backtest.model import fit_and_predict
    r = fit_and_predict()
    test = r["test"]
    p, y = test["p_on_time"].to_numpy(), test["paid_on_time"].to_numpy()
    briers = (p - y) ** 2

    idx = np.unique(np.linspace(0, len(test) - 1, REPLAY_N).round().astype(int))
    def snap(st):  # history is rebuilt from steps when seeding; keeps the cache small
        return {k: v for k, v in st.items() if k != "history"}

    state = engine.fresh()
    steps, states = [], [snap(state)]
    pending = {}  # outcomes replayed -> state with the promotion still pending (before the replay approves it)
    for i in idx:
        row = test.iloc[i]
        t = row["InvoiceDate"].strftime("%Y-%m-%d")
        pi, paid = round(float(row["p_on_time"]), 4), bool(row["paid_on_time"])
        state, events = engine.apply_outcome(state, pi, paid, int(round(float(row["InvoiceAmount"]) * 100)), t)
        event = events[0]["payload"]["event"]
        promo = None
        if any(e["type"] == "promotion_requested" for e in events):
            promo = dict(state["pending_promotion"])
            pending[str(len(steps) + 1)] = snap(state)
            state, _ = engine.approve_promotion(state, t)  # approved inside the replay
            event = "promotion"
        states.append(snap(state))
        step = {"t": t, "limit_cents": engine.limit_cents(state), "brier": round(float((pi - paid) ** 2), 4),
                "event": event, "p_on_time": pi, "paid_on_time": paid,
                "lower_bound": round(engine.lower_bound(state), 4), "tier": state["tier"],
                "halvings": state["halvings"], "invoice": f"INV-{row['invoiceNumber']}"}
        if promo:
            step["promotion"] = {"to_tier": promo["to_tier"],
                                 "limit_before_cents": promo["current_limit_cents"],
                                 "ceiling_before_cents": promo["current_ceiling_cents"],
                                 "proposed_ceiling_cents": promo["proposed_ceiling_cents"],
                                 "approved": "in replay"}
        steps.append(step)

    cov = _coverage(test, r.get("params"))
    comparison = None
    if "p_fallback" in test:
        pf = test["p_fallback"].to_numpy()
        comparison = {"model": r["fallback_name"], "brier": round(float(((pf - y) ** 2).mean()), 4)}
    return {
        "label": LABEL,
        "source_note": SOURCE_NOTE,
        "model": r["model_name"],
        "n_train": int(len(r["train"])), "n_test": int(len(test)), "n_replay": len(steps),
        "steps": steps,
        "brier": round(float(briers.mean()), 4),
        "brier_baseline": round(float(((y.mean() - y) ** 2).mean()), 4),
        "calibration": _calibration(p, y),
        "coverage": cov["coverage"], "coverage_target": cov["target"], "coverage_note": cov["note"],
        "comparison_model": comparison,
        "notes": ["Trust weights clamp to 0.2 for every replayed invoice: amounts in this sample dataset "
                  "are under $1,000 (w = amount_cents / 1,000,000, clamped to [0.2, 5]).",
                  "Promotions are requested by the trust engine and approved automatically inside the replay; "
                  "live promotions wait for POST /trust/promotion/approve."],
        "_states": states,
        "_pending": pending,
    }


def _write(result: dict) -> None:
    CACHE.write_text(json.dumps(result, separators=(",", ":")) + "\n")
    k = pick_demo_k(result)
    promos = [{"step": int(j), "to_tier": st["pending_promotion"]["to_tier"], "limit_cents": engine.limit_cents(st),
               "proposed_ceiling_cents": st["pending_promotion"]["proposed_ceiling_cents"]}
              for j, st in sorted(result["_pending"].items(), key=lambda kv: int(kv[0]))]
    SEED_FILE.write_text(json.dumps({"K": k, "limit_cents": engine.limit_cents(result["_states"][k]),
                                     "pending_promotions": promos,
                                     "target_cents": DEMO_TARGET_CENTS, "label": LABEL}, indent=2) + "\n")


def pick_demo_k(result: dict) -> int:
    """First K (outcomes replayed) whose limit is within 5% of $20,000; else the closest K."""
    states = result["_states"]
    for k, st in enumerate(states):
        if abs(engine.limit_cents(st) - DEMO_TARGET_CENTS) <= 0.05 * DEMO_TARGET_CENTS:
            return k
    best = min(range(len(states)), key=lambda k: (abs(engine.limit_cents(states[k]) - DEMO_TARGET_CENTS), k))
    return best


def load(refresh: bool = False) -> dict:
    if not refresh and CACHE.exists():
        return json.loads(CACHE.read_text())
    result = compute()
    _write(result)
    return result


def run(refresh: bool = False) -> dict:
    """GET /backtest: the cached replay, without the internal state snapshots."""
    return {k: v for k, v in load(refresh).items() if not k.startswith("_")}


def state_after(k: int, stop_at_pending_promotion: bool = False, promotion_tier: int | None = None) -> dict:
    """Trust state after the replay's first k outcomes (for POST /trust/seed).

    stop_at_pending_promotion: keep replaying from k to the next promotion request and stop there,
    with the promotion still pending, so POST /trust/promotion/approve does the real approval.
    promotion_tier: with stop_at_pending_promotion, stop at the request for THIS tier (e.g. 2 = "up to
    $40,000"), whatever step it falls on; robust to the model being refitted.
    """
    result = load()
    states = result["_states"]
    if not 0 <= k < len(states):
        raise ValueError(f"replay_steps must be between 0 and {len(states) - 1}")
    steps = result["steps"]
    if stop_at_pending_promotion:
        pend = result.get("_pending") or {}
        later = sorted(int(j) for j in pend if int(j) >= k and
                       (promotion_tier is None or pend[j]["pending_promotion"]["to_tier"] == promotion_tier))
        if not later:
            which = f"to tier {promotion_tier} " if promotion_tier is not None else ""
            raise ValueError(f"no promotion {which}is requested in the replay at or after step {k}")
        j = later[0]
        s = json.loads(json.dumps(pend[str(j)]))
        s["history"] = [{"t": st["t"], "limit_cents": st["limit_cents"], "event": st["event"]}
                        for st in steps[:j - 1]]
        s["history"].append({"t": steps[j - 1]["t"], "limit_cents": engine.limit_cents(s),
                             "event": "promotion_requested"})
        s["seeded_from"] = {"replay_steps": j, "requested_steps": k, "stopped_at_pending_promotion": True,
                            "label": LABEL}
        return s
    s = json.loads(json.dumps(states[k]))
    s["history"] = [{"t": st["t"], "limit_cents": st["limit_cents"], "event": st["event"]}
                    for st in steps[:k]]
    s["seeded_from"] = {"replay_steps": k, "label": LABEL}
    return s
