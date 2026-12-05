import asyncio
import json
from typing import Optional

from fastapi import APIRouter
from fastapi.responses import StreamingResponse
from pydantic import BaseModel

from server.ledger import api

router = APIRouter(tags=["ledger (Navneet)"])


class TamperIn(BaseModel):
    seq: int = 3
    field: str = "payload"
    value: object = {"note": "edited"}


@router.get("/ledger")
def ledger(case_id: Optional[str] = None):
    return api.get_ledger(case_id)


@router.post("/ledger/tamper")
def tamper(body: TamperIn):
    return api.tamper(body.seq, body.field, body.value)


@router.get("/events/stream")
async def stream():
    """SSE. Mock: replays fixture events once a second. Navneet: switch to the change stream."""
    events = api.get_ledger().get("events", []) if True else []

    async def gen():
        for e in events:
            yield f"data: {json.dumps(e)}\n\n"
            await asyncio.sleep(1)

    return StreamingResponse(gen(), media_type="text/event-stream")
