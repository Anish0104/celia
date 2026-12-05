from fastapi import APIRouter

from server.common import mock_or
from server.payments import api

router = APIRouter(tags=["payments (Anish)"])


@router.post("/intents/{intent_id}/pay")
def pay(intent_id: str):
    return mock_or("payments", "payment", api.pay, intent_id)


@router.post("/payments/mock/{intent_id}/settle")
def settle(intent_id: str):
    return mock_or("payments", "outcome", api.settle_mock, intent_id)
