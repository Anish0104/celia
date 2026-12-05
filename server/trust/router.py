from fastapi import APIRouter

from server.common import mock_or
from server.trust import api

router = APIRouter(tags=["trust (Juvana)"])


@router.get("/trust")
def trust():
    return mock_or("trust", "trust", api.current)


@router.post("/trust/promotion/approve")
def approve():
    return mock_or("trust", "trust", api.approve_promotion)
