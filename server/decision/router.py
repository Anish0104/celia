from typing import Optional

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from server.common import mock_or
from server.decision import api, rerun
from server.reader import api as reader

router = APIRouter(tags=["decision (Navneet)"])
router.add_event_handler("startup", rerun.start)  # news -> re-run watcher (only when decision is real)


class DecideIn(BaseModel):
    case_id: str
    assumptions: Optional[dict] = None  # slider overrides: p_default, response_effect, r
    fast: bool = False


def _case(case_id: str) -> dict:
    try:
        return reader.get_case(case_id)
    except HTTPException:  # the reader's own 404/422
        raise
    except Exception as e:  # noqa: BLE001
        raise HTTPException(404, f"case {case_id}: {e}")


@router.post("/decide")
def decide(body: DecideIn):
    if body.assumptions and body.assumptions.get("p_default", 0) >= 0.1:
        return mock_or("decision", "decision_abstain", lambda: api.decide(_case(body.case_id), body.assumptions, body.fast))
    return mock_or("decision", "decision", lambda: api.decide(_case(body.case_id), body.assumptions, body.fast))


@router.get("/decisions/latest")
def latest(customer_id: str):
    """The customer's open case and its latest decision (after a news re-run, the new one)."""
    oc = api.latest_for_customer(customer_id)
    if not oc:
        raise HTTPException(404, f"no open case for customer {customer_id}")
    return {**oc, "decision": api.get_decision(oc["decision_id"])}


@router.get("/decisions/rerun/status")
def rerun_status():
    return rerun.STATUS


@router.post("/demo/navneet/reset")
def demo_reset():
    """Demo: remove the illustrative news, forget open cases and seen news, undo any ledger tamper,
    so Act 1 starts from the 3-month plan again. Real news and the hash chain are kept."""
    from server.ledger import api as ledger
    out = ledger.demo_reset(clear=(api.OPEN_CASES,))
    rerun.reset()
    return out


@router.get("/decisions/{decision_id}")
def get_decision(decision_id: str):
    d = api.get_decision(decision_id)
    if d is None:
        raise HTTPException(404, f"decision {decision_id} not found")
    return d
