from fastapi import APIRouter

from server.backtest import api
from server.common import mock_or

router = APIRouter(tags=["backtest (Juvana)"])


@router.get("/backtest")
def backtest():
    return mock_or("backtest", "backtest", api.run)
