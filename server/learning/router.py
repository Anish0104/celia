from typing import Optional

from fastapi import APIRouter
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field

from server.learning import api

router = APIRouter(tags=["learning (Juvana)"])


@router.post("/outcomes")
def outcomes(body: dict):
    try:
        return api.score_outcome(body)
    except api.LearningError as e:
        return JSONResponse(status_code=e.status, content=e.body)


@router.post("/preferences")
def preferences(body: dict):
    try:
        return api.add_preference(body)
    except api.LearningError as e:
        return JSONResponse(status_code=e.status, content=e.body)


class DemoResetIn(BaseModel):
    replay_steps: Optional[int] = Field(default=None, ge=0)  # None = fresh trust ($5,000)
    stop_at_pending_promotion: bool = False
    promotion_tier: Optional[int] = Field(default=None, ge=1, le=3)


@router.post("/demo/juvana/reset")
def demo_reset(body: DemoResetIn = DemoResetIn()):
    """Demo helper (not in the contract): clear cases/outcomes/live preferences, then reset or seed trust."""
    try:
        return api.demo_reset(body.replay_steps, body.stop_at_pending_promotion, body.promotion_tier)
    except ValueError as e:
        return JSONResponse(status_code=422, content={"error": str(e)})
