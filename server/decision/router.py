from typing import Optional

from fastapi import APIRouter
from pydantic import BaseModel

from server.common import mock_or
from server.decision import api
from server.reader import api as reader

router = APIRouter(tags=["decision (Navneet)"])


class DecideIn(BaseModel):
    case_id: str
    assumptions: Optional[dict] = None


@router.post("/decide")
def decide(body: DecideIn):
    if body.assumptions and body.assumptions.get("p_default", 0) >= 0.1:
        return mock_or("decision", "decision_abstain", lambda: api.decide(reader.get_case(body.case_id), body.assumptions))
    return mock_or("decision", "decision", lambda: api.decide(reader.get_case(body.case_id), body.assumptions))
