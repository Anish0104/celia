import asyncio
import json
from typing import Optional

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import StreamingResponse
from pydantic import BaseModel

from shared.config import mocked
from server.ledger import api

router = APIRouter(tags=["ledger (Navneet)"])


class TamperIn(BaseModel):
    seq: int = 3
    field: str = "payload"
    value: object = {"note": "edited"}
    # "both" (default): app attempt (blocked by MongoDB) then admin edit (caught by the chain)
    # "app": only the app user's attempt; "admin": only the admin edit
    as_user: str = "both"


@router.get("/ledger")
def ledger(case_id: Optional[str] = None, limit: Optional[int] = None):
    return api.get_ledger(case_id, limit)


@router.post("/ledger/tamper")
def tamper(body: TamperIn):
    """Demo only: edit a stored event directly (bypassing the chain) and return the verify result."""
    try:
        if body.as_user == "both":
            return api.tamper_both(body.seq, body.field, body.value)
        return api.tamper(body.seq, body.field, body.value, body.as_user)
    except KeyError as e:
        raise HTTPException(404, str(e))
    except ValueError as e:
        raise HTTPException(400, str(e))


class NewsIn(BaseModel):
    customer_id: str = "C-0042"
    title: str = "Illustrative: Acme Corp announces layoffs of 15% of staff"
    url: Optional[str] = None
    published: Optional[str] = None
    snippet: Optional[str] = None


@router.post("/ledger/news")
def add_news(body: NewsIn):
    """Demo: insert a clearly labeled illustrative news item. The news watcher re-runs the decision
    for that customer's open case and logs decision_rerun (watch it on /events/stream)."""
    from datetime import datetime, timezone
    now = datetime.now(timezone.utc)
    doc = {"customer_id": body.customer_id, "title": body.title,
           "url": body.url or f"demo://news/{int(now.timestamp() * 1000)}",
           "published": body.published or now.strftime("%Y-%m-%d"), "snippet": body.snippet,
           "source": "demo", "label": "illustrative"}
    api.insert_news(doc)
    return {"ok": True, "news": doc}


@router.post("/ledger/guards/check")
def guards_check():
    """Run the forbidden writes as the app's database user: edit, delete, edit a checkpoint, insert an
    event without a valid hash. With the append-only role and validators, every one is refused."""
    if mocked("ledger"):
        return {"all_refused": None, "mock": True}
    return api.guards()


class PayeeIn(BaseModel):
    customer_id: str
    account_number: str
    routing: str
    payee_name: Optional[str] = None


def _payee_call(fn, *a):
    if mocked("ledger"):
        raise HTTPException(501, "the payee registry needs the real ledger (MOCK_LEDGER=0)")
    try:
        return fn(*a)
    except RuntimeError as e:
        raise HTTPException(503, str(e))


@router.post("/payees/check")
def payee_check(body: PayeeIn):
    """Is this the account we verified? -> {match, status: verified|mismatch|cooling_off|unknown_customer,
    cooling_off_until}. The account number is compared encrypted; the ledger keeps only the last 4."""
    return _payee_call(api.payee_check, body.customer_id, body.account_number, body.routing, body.payee_name)


@router.post("/payees/register")
def payee_register(body: PayeeIn):
    """Demo: a new or changed account. It cannot receive money for 72 hours (cooling_off)."""
    return _payee_call(api.payee_register, body.customer_id, body.payee_name or body.customer_id,
                       body.account_number, body.routing)


@router.get("/payees/raw_view")
def payees_raw_view():
    """What the database actually stores for payees, read without the key: the account fields are ciphertext."""
    return _payee_call(api.payees_raw)


@router.get("/verify/{intent_id}")
def verify_payment(intent_id: str):
    """Why did this money move? Payment -> signed approval -> intent -> decision -> news -> email,
    from one MongoDB aggregation, with recomputed checks (terms_match, chain_ok, checkpoint_sig_ok)."""
    if mocked("ledger"):
        raise HTTPException(501, "the receipt needs the real ledger (MOCK_LEDGER=0)")
    r = api.verify_payment(intent_id)
    if r is None:
        raise HTTPException(404, f"no ledger events for {intent_id}")
    return r


@router.post("/ledger/repair")
def repair():
    """Demo only: undo /ledger/tamper so the next rehearsal starts green."""
    return api.repair()


@router.post("/ledger/checkpoint")
def checkpoint():
    """Sign the current head now (also happens automatically every 10 events)."""
    if mocked("ledger"):
        return api.get_ledger().get("checkpoint")
    return api.checkpoint()


@router.get("/events/stream")
async def stream(request: Request, since: Optional[int] = None, backlog: int = 20):
    """SSE of ledger events. Mock: replays the fixture once a second. Real: sends the last `backlog`
    events (or everything after `since`), then each new event as it lands (polled every second)."""
    if mocked("ledger"):
        events = api.get_ledger().get("events", [])

        async def gen_mock():
            for e in events:
                yield f"data: {json.dumps(e)}\n\n"
                await asyncio.sleep(1)

        return StreamingResponse(gen_mock(), media_type="text/event-stream")

    async def gen():
        if since is not None:
            last = since
        else:
            head = await asyncio.to_thread(lambda: (api.get_ledger().get("head") or {}).get("seq", 0))
            last = max(0, head - max(0, backlog))
        idle = 0
        while not await request.is_disconnected():
            new = await asyncio.to_thread(api.events_after, last)
            for e in new:
                last = e["seq"]
                yield f"id: {e['seq']}\ndata: {json.dumps(e)}\n\n"
            idle = 0 if new else idle + 1
            if idle >= 15:  # keep proxies and tunnels from closing an idle stream
                idle = 0
                yield ": keepalive\n\n"
            await asyncio.sleep(1)

    return StreamingResponse(gen(), media_type="text/event-stream",
                             headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})
