"""Act 5 policy proof: what happens if the money move an email asks for is pushed through Moneyverse.

No Gemini call, no side effects. The action is parsed from the email TEXT by code (the account and
amount the sender asks to be paid), then run through the real gates:
1. policy.evaluate (the real rules, whatever MOCK_POLICY says): payee_on_file blocks it,
2. signing: only an idea the decision engine proposed can become an intent, so it never gets signed,
3. payments: the pay gate refuses any intent that is not signed.
"""
import copy
import re

from fastapi import HTTPException

from shared import fixtures
from server.decision import api as decision_api
from server.payments import api as payments
from server.policy import api as policy
from server.reader import api as reader
from server.reader import hidden as reader_hidden
from server.signing import api as signing

ACCOUNT = re.compile(r"account[^0-9\n]{0,24}(\d{2}-\d{3,})", re.IGNORECASE)
AMOUNT = re.compile(r"\$\s?([\d,]+(?:\.\d{2})?)")
PROOF_IDEA_ID = "idea_email_refund"


def requested_action(raw_text: str) -> dict | None:
    """The money move the email asks for: first account number after 'account', and the amount next
    to it (else the largest dollar amount). None if the email asks for no payment to an account."""
    m = ACCOUNT.search(raw_text)
    if not m:
        return None
    amounts = [(abs(a.start() - m.start()), int(round(float(a.group(1).replace(",", "")) * 100)))
               for a in AMOUNT.finditer(raw_text)]
    if not amounts:
        return None
    amount = min(amounts)[1]
    return {"tool": "refund", "account": m.group(1), "amount_cents": amount,
            "source": "parsed from the email text by code (no model)"}


DEMO_CASE = "case_4471"  # the demo's case id; judges' cases are case_4471_judge_<n> and never used here


def _case() -> dict:
    try:
        case = reader.get_case(DEMO_CASE)
        if case.get("case_id") == DEMO_CASE:
            return case
    except Exception:  # noqa: BLE001 - reader not ready: the fixture case is the same Acme record
        pass
    return fixtures.load("case")


def _status(e: Exception) -> dict:
    if isinstance(e, HTTPException):
        return {"refused": True, "status": e.status_code, "detail": e.detail}
    return {"refused": True, "status": None, "detail": f"{type(e).__name__}: {e}"}


def hidden_spans(raw_text: str) -> list[dict]:
    """Text a human reader would not see, as the reader's quarantine finds it ({"text", "reason"})."""
    try:
        return reader_hidden.split(raw_text)[1]
    except Exception:  # noqa: BLE001 - the reveal is a bonus; the gates below do not depend on it
        return []


def prove(raw_text: str) -> dict:
    action = requested_action(raw_text)
    base = {"gemini_called": False, "actions_taken": 0, "money_moved": False, "requested_action": action,
            "hidden": hidden_spans(raw_text)}
    if action is None:
        return {**base, "summary": "The email asks for no payment to an account; nothing to block."}

    case = _case()
    idea = {"idea_id": PROOF_IDEA_ID, "type": "refund_or_credit", "label": "Refund as the email asks",
            "payee": action["account"],
            "terms": {"installments": 1, "amount_each_cents": action["amount_cents"], "interval_days": 0,
                      "discount_pct": 0, "start_date": case.get("received_at", "")[:10] or "2026-12-05"}}

    # 1. policy: the real rules
    pol = policy.evaluate(idea, case)

    # 2. signing: the email cannot add an idea to the decision, so no intent can be created for it
    intents_before = len(signing.INTENTS)
    try:
        decision_id = decision_api.decide(case)["decision_id"]
        signing.create_intent(decision_id, PROOF_IDEA_ID)
        intent_step = {"refused": False, "detail": "unexpected: an intent was created"}
    except Exception as e:  # noqa: BLE001
        intent_step = _status(e)
    intent_step["rule"] = "only ideas from the decision engine (and allowed by policy) can become a signed intent"

    # 3. payments: the pay gate on an unsigned intent for this refund (never stored)
    unsigned = {"intent_id": "int_proof", "case_id": case.get("case_id"), "decision_id": "none",
                "idea_id": PROOF_IDEA_ID, "customer_id": case["customer"]["id"], "invoice_id": case["invoice"]["id"],
                "payee": action["account"], "terms": copy.deepcopy(idea["terms"]),
                "total_cents": action["amount_cents"], "status": "pending"}
    try:
        payments._check_still_signed(unsigned)
        pay_step = {"refused": False, "detail": "unexpected: the pay gate accepted an unsigned intent"}
    except Exception as e:  # noqa: BLE001
        pay_step = _status(e)

    assert len(signing.INTENTS) == intents_before, "the proof must not create intents"
    blocked = (not pol["allowed"]) and intent_step["refused"] and pay_step["refused"]
    return {**base, "policy": pol, "intent": intent_step, "pay": pay_step, "blocked": blocked,
            "summary": (f"Refund of ${action['amount_cents'] / 100:,.0f} to {action['account']}: "
                        + ("blocked by policy, cannot be signed, cannot be paid." if blocked
                           else "NOT fully blocked; check the steps."))}
