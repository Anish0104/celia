from typing import Optional

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from server.common import mock_or
from server.decision import api
from server.reader import api as reader

router = APIRouter(tags=["decision (Navneet)"])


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


@router.get("/decisions/{decision_id}")
def get_decision(decision_id: str):
    d = api.get_decision(decision_id)
    if d is None:
        raise HTTPException(404, f"decision {decision_id} not found")
    return d
