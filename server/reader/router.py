from fastapi import APIRouter
from pydantic import BaseModel

from server.common import mock_or
from server.reader import api

router = APIRouter(tags=["reader (Juvana)"])


class CaseIn(BaseModel):
    channel: str = "email"
    raw_text: str


@router.post("/cases")
def create_case(body: CaseIn):
    return mock_or("reader", "case", api.read, body.channel, body.raw_text)


@router.get("/cases/{case_id}")
def get_case(case_id: str):
    return mock_or("reader", "case", api.get_case, case_id)
