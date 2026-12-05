"""Assistant route (docs/CONTRACTS.md, "Assistant"). Prefix /assistant.

Registered in server/main.py by Anish:
    from server.assistant.router import router as assistant_router
    app.include_router(assistant_router)
"""
from fastapi import APIRouter

from server.assistant import api
from server.assistant.models import AskIn, AskOut

router = APIRouter(prefix="/assistant", tags=["assistant (Juvana)"])


@router.post("/ask", response_model=AskOut)
def ask(body: AskIn):
    return api.ask(body)
