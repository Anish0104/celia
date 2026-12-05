"""Call routes (docs/CONTRACTS.md, "Call: Celia on the phone"). Prefix /call. Owner: Anish."""
from __future__ import annotations

from typing import Any

from fastapi import APIRouter, HTTPException, Request, Response
from pydantic import BaseModel, Field

from server.call import api
from server.reader import call as reader
from server.reader.call_router import MAX_BODY, parse_multipart

router = APIRouter(prefix="/call", tags=["call (Anish)"])


class CallIn(BaseModel):
    call_id: str


class TurnIn(BaseModel):
    call_id: str
    text: str
    speaker: str = "caller"


class ToolIn(BaseModel):
    call_id: str
    args: dict[str, Any] = Field(default_factory=dict)


@router.post("/start")
def start():
    return api.start()


@router.post("/token")
def token(body: CallIn):
    return api.mint_token(body.call_id)


@router.post("/turn")
def turn(body: TurnIn):
    return api.turn(body.call_id, body.text, body.speaker)


@router.post("/scan")
async def scan(request: Request):
    raw = await request.body()
    if len(raw) > MAX_BODY:
        raise HTTPException(413, {"error": "image_too_large"})
    try:
        image, fields = parse_multipart(request.headers.get("content-type", ""), raw)
    except reader.CallReject as r:
        raise HTTPException(r.status, r.body)
    if not image:
        raise HTTPException(422, {"error": "missing_image"})
    return api.scan(fields.get("call_id") or "", image)


@router.post("/tool/{name}")
def tool(name: str, body: ToolIn):
    return api.run_tool(body.call_id, name, body.args)


@router.post("/end")
def end(body: CallIn):
    return api.end(body.call_id)


@router.get("/latest", responses={204: {"description": "no call yet"}})
def latest():
    """The most recent call's state, or 204 (no body) if there is none."""
    st = api.latest()
    return Response(status_code=204) if st is None else st


@router.get("/{call_id}")
def get(call_id: str):
    return api.state(call_id)
