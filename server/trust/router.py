from typing import Optional

from fastapi import APIRouter
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field

from server.common import mock_or
from server.trust import api

router = APIRouter(tags=["trust (Juvana)"])


@router.get("/trust")
def trust():
    return mock_or("trust", "trust", api.current)


@router.post("/trust/promotion/approve")
def approve():
    try:
        return mock_or("trust", "trust", api.approve_promotion)
    except api.TrustError as e:
        return JSONResponse(status_code=e.status, content={"error": str(e), "trust": api.current()})


class SeedIn(BaseModel):
    replay_steps: int = Field(ge=0)
    stop_at_pending_promotion: bool = False  # replay to the next promotion and leave it pending
    promotion_tier: Optional[int] = Field(default=None, ge=1, le=3)  # stop at the request for this tier


@router.post("/trust/seed")
def seed(body: SeedIn):
    try:
        return mock_or("trust", "trust", api.seed, body.replay_steps, body.stop_at_pending_promotion,
                       body.promotion_tier)
    except (ValueError, FileNotFoundError) as e:
        return JSONResponse(status_code=422, content={"error": str(e)})


@router.post("/trust/reset")
def reset():
    """Demo helper (not in the contract): back to a fresh trust state."""
    return mock_or("trust", "trust", api.reset)
