from typing import Optional

from fastapi import APIRouter
from fastapi.responses import JSONResponse
from pydantic import BaseModel

from server.common import mock_or
from server.reader import api

router = APIRouter(tags=["reader (Juvana)"])


class CaseIn(BaseModel):
    channel: str = "email"
    raw_text: Optional[str] = None
    invoice_id: Optional[str] = None  # channel "invoice": open a case from our records (proposed additive field)
    case_id: Optional[str] = None     # attach this email to an existing case (proposed additive field)


@router.post("/cases")
def create_case(body: CaseIn):
    try:
        return mock_or("reader", "case", api.read, body.channel, body.raw_text, body.invoice_id, body.case_id)
    except api.ReaderReject as r:
        return JSONResponse(status_code=r.status, content=r.body)


@router.get("/cases/{case_id}")
def get_case(case_id: str):
    try:
        return mock_or("reader", "case", api.get_case, case_id)
    except api.ReaderReject as r:
        return JSONResponse(status_code=r.status, content=r.body)
