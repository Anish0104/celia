from fastapi import APIRouter
from pydantic import BaseModel

from server.policy import api

router = APIRouter(tags=["policy (Anish)"])


class CheckIn(BaseModel):
    idea: dict
    case: dict


@router.post("/policy/check")
def check(body: CheckIn):
    return api.check(body.idea, body.case)
