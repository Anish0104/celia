from fastapi import APIRouter
from pydantic import BaseModel

from server.common import mock_or
from server.signing import api

router = APIRouter(tags=["signing (Anish)"])


class IntentIn(BaseModel):
    decision_id: str
    idea_id: str


class TamperIn(BaseModel):
    field: str = "terms.amount_each_cents"
    new_value: int | str = 1800000


class UserIn(BaseModel):
    user: str = "judge-1"


@router.post("/passkeys/register/options")
def register_options(body: UserIn):
    return mock_or("signing", "intent", api.register_options, body.user)


@router.post("/passkeys/register/verify")
def register_verify(body: dict):
    return mock_or("signing", "intent", api.register_verify, body)


@router.post("/intents")
def create_intent(body: IntentIn):
    return mock_or("signing", "intent", api.create_intent, body.decision_id, body.idea_id)


@router.get("/intents/{intent_id}/sign-options")
def sign_options(intent_id: str):
    return mock_or("signing", "intent", api.sign_options, intent_id)


@router.post("/intents/{intent_id}/sign")
def sign(intent_id: str, body: dict):
    return mock_or("signing", "intent_signed", api.sign, intent_id, body)


@router.post("/intents/{intent_id}/tamper-test")
def tamper(intent_id: str, body: TamperIn):
    return mock_or("signing", "tamper", api.tamper_test, intent_id, body.field, body.new_value)
