from fastapi import APIRouter
from pydantic import BaseModel

from server.common import mock_or
from server.twin import api

router = APIRouter(tags=["twin (Anish)"])


class TwinIn(BaseModel):
    raw_text: str


@router.post("/twin")
def twin(body: TwinIn):
    return mock_or("twin", "twin", api.run, body.raw_text)
