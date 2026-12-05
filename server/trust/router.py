from fastapi import APIRouter
from pydantic import BaseModel

from server.common import mock_or
from server.trust import api

router = APIRouter(tags=["trust (Juvana)"])


@router.get("/trust")
def trust():
    return mock_or("trust", "trust", api.current)


@router.post("/trust/promotion/approve")
def approve():
    return mock_or("trust", "trust", api.approve_promotion)


class SeedIn(BaseModel):
    replay_steps: int


@router.post("/trust/seed")
def seed(body: SeedIn):
    return mock_or("trust", "trust", api.seed, body.replay_steps)
