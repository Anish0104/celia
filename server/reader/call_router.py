"""Call-scene routes (docs/CONTRACTS.md, "Reader: call scene"). Prefix /reader.

Registered in server/main.py by Anish:
    from server.reader.call_router import router as reader_call_router
    app.include_router(reader_call_router)

The multipart upload is parsed with the standard library, so no extra package is needed.
"""
from __future__ import annotations

from email.parser import BytesParser
from email.policy import HTTP

from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse

from server.reader import call
from server.reader.call_models import ReconcileIn, VoiceTurnIn

router = APIRouter(prefix="/reader", tags=["reader call scene (Juvana)"])
MAX_BODY = call.MAX_IMAGE_BYTES + 64 * 1024


def _reject(r: call.CallReject) -> JSONResponse:
    return JSONResponse(status_code=r.status, content=r.body)


def parse_multipart(content_type: str, body: bytes) -> tuple[bytes | None, dict]:
    """-> (first file's bytes, {field: text}) from a multipart/form-data body."""
    msg = BytesParser(policy=HTTP).parsebytes(b"Content-Type: " + content_type.encode() + b"\r\n\r\n" + body)
    if not msg.is_multipart():
        raise call.CallReject(422, {"error": "expected multipart/form-data with an image file"})
    image, fields = None, {}
    for part in msg.iter_parts():
        name = part.get_param("name", header="content-disposition")
        data = part.get_payload(decode=True) or b""
        if part.get_filename() is not None or name in ("image", "file"):
            if image is None:
                image = data
        elif name:
            fields[name] = data.decode("utf-8", "replace").strip() or None
    return image, fields


@router.post("/scan")
async def scan(request: Request):
    try:
        if int(request.headers.get("content-length") or 0) > MAX_BODY:
            raise call.CallReject(413, {"error": "image_too_large", "max_bytes": call.MAX_IMAGE_BYTES})
        body = await request.body()
        if len(body) > MAX_BODY:
            raise call.CallReject(413, {"error": "image_too_large", "max_bytes": call.MAX_IMAGE_BYTES})
        image, fields = parse_multipart(request.headers.get("content-type", ""), body)
        return call.scan(image or b"", fields.get("call_id"), fields.get("invoice_id"))
    except call.CallReject as r:
        return _reject(r)


@router.post("/voice_turn")
def voice_turn(body: VoiceTurnIn):
    try:
        return call.voice_turn(body.call_id, body.text, body.invoice_id, body.speaker)
    except call.CallReject as r:
        return _reject(r)


@router.post("/reconcile")
def reconcile(body: ReconcileIn):
    try:
        return call.reconcile(body.call_id, body.invoice_id)
    except call.CallReject as r:
        return _reject(r)
