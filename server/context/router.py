from fastapi import APIRouter
from pydantic import BaseModel

from server.context import api

router = APIRouter(tags=["context (Anish)"])


class EnrichIn(BaseModel):
    case: dict


@router.post("/context/enrich")
def enrich(body: EnrichIn):
    """The case with context.news (You.com) and context.memory (Cognee), or fixture fallbacks."""
    return api.enrich(body.case)
