"""payments module. Owner: Anish.

Only a signed Intent can become a payment link, and only while its stored terms still hash to what
the human signed. Swipelux is not confirmed, so links are MOCK links (provider "mock", sandbox page
/pay/mock/{id}). The Intent keeps status "signed" while the link is open and becomes "paid" when the
(simulated) payment settles. Payment records live in PAYMENTS, in memory.
"""
import copy
from datetime import datetime, timedelta, timezone

from fastapi import HTTPException

from shared import events
from server.learning import api as learning_api
from server.signing import api as signing

DEFAULT_P_ON_TIME = 0.8

# intent_id -> payment record
PAYMENTS: dict[str, dict] = {}


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _iso(t: datetime) -> str:
    return t.strftime("%Y-%m-%dT%H:%M:%SZ")


def _check_still_signed(intent: dict) -> None:
    """409 unless the intent is signed and its stored terms still match the signature."""
    if intent["status"] != "signed":
        raise HTTPException(409, f"intent {intent['intent_id']} is {intent['status']}, not signed")
    if signing.hash_of(intent) != signing.signed_hash(intent["intent_id"]):
        raise HTTPException(409, "terms changed since signing; hash no longer matches the signature")
    ok, reason = signing.signature_valid_for(intent)
    if not ok:
        raise HTTPException(409, f"signature no longer verifies: {reason}")


def pay(intent_id: str) -> dict:
    """Create (or return the existing) mock payment link for a signed intent."""
    intent = signing.get_intent(intent_id)
    existing = PAYMENTS.get(intent_id)
    if existing and existing["status"] == "settled":
        return existing
    _check_still_signed(intent)
    if existing:
        return existing

    t = intent["terms"]
    payment = {
        "intent_id": intent_id, "case_id": intent["case_id"],
        "payment_url": f"/pay/mock/{intent_id}", "status": "link_created", "provider": "mock",
        "installment": 1, "installments": t["installments"], "amount_cents": t["amount_each_cents"],
        "total_cents": intent["total_cents"], "hash": signing.signed_hash(intent_id),
        "created_at": _iso(_now()), "settled_at": None,
    }
    PAYMENTS[intent_id] = payment
    events.log_event("payment_link_created", intent["case_id"], "payments",
                     {"intent_id": intent_id, "payment_url": payment["payment_url"], "provider": "mock",
                      "installment": 1, "amount_cents": payment["amount_cents"], "hash": payment["hash"]})
    return payment


def _forecast(intent: dict) -> dict:
    """p_on_time and pay interval from the decision: the signed idea, then the winner, else 0.8."""
    try:
        decision = signing.load_decision(intent["decision_id"])
    except HTTPException:
        decision = {}
    ideas = {i["idea_id"]: i for i in decision.get("ideas", [])}
    p, interval = None, None
    for idea_id in (intent["idea_id"], decision.get("winner_id")):
        sim = (ideas.get(idea_id) or {}).get("sim") or {}
        if p is None and isinstance(sim.get("p_on_time"), (int, float)):
            p = float(sim["p_on_time"])
        if interval is None and sim.get("pay_interval"):
            interval = {"lo": sim["pay_interval"]["lo"], "hi": sim["pay_interval"]["hi"]}
    if interval is None:
        t = intent["terms"]
        start = datetime.strptime(t["start_date"], "%Y-%m-%d")
        end = start + timedelta(days=t["interval_days"] * max(t["installments"] - 1, 0))
        interval = {"lo": t["start_date"], "hi": end.strftime("%Y-%m-%d")}
    return {"p_on_time": p if p is not None else DEFAULT_P_ON_TIME, "interval": interval}


def settle_mock(intent_id: str) -> dict:
    """Demo helper: the sandbox payment for installment 1 arrives. Logs payment_received, marks the
    intent paid, then scores the outcome through the learning loop (source "demo")."""
    intent = signing.get_intent(intent_id)
    payment = PAYMENTS.get(intent_id)
    if payment is None:
        raise HTTPException(409, f"no payment link for {intent_id}; call /intents/{intent_id}/pay first")
    if payment["status"] == "settled":
        raise HTTPException(409, f"payment for {intent_id} already settled")
    _check_still_signed(intent)

    now = _now()
    payment.update(status="settled", settled_at=_iso(now))
    intent["status"] = "paid"
    events.log_event("payment_received", intent["case_id"], "payments",
                     {"intent_id": intent_id, "amount_cents": payment["amount_cents"], "installment": 1,
                      "provider": "mock", "source": "demo"})

    outcome = {
        "intent_id": intent_id, "case_id": intent["case_id"], "forecast": _forecast(intent),
        "actual": {"paid_on_time": True, "recovered_cents": payment["amount_cents"],
                   "settled_date": now.strftime("%Y-%m-%d")},
        "source": "demo",
    }
    scored = learning_api.score_outcome(copy.deepcopy(outcome))  # Juvana: brier, trust update (stub when mocked)
    learned = scored.get("outcome") or {}
    # Our outcome is the record of truth for this payment; take only what learning adds to it.
    outcome.update({k: learned[k] for k in ("outcome_id", "brier") if k in learned})
    return {**outcome, "trust": scored.get("trust"), "payment": payment}
