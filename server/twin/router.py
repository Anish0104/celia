from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from server.common import mock_or
from server.twin import api

router = APIRouter(tags=["twin (Anish)"])


class TwinIn(BaseModel):
    raw_text: str


@router.post("/twin")
def twin(body: TwinIn):
    """Live run of the Reckless Twin (fake tools). Falls back to the latest cached real run for a
    known email if Gemini is unavailable."""
    return mock_or("twin", "twin", api.run_or_cached, body.raw_text)


@router.get("/twin/cached")
def twin_cached(email: str = "acme_attack"):
    """The most recent REAL cached run for one of shared/fixtures/emails (Act 5)."""
    return mock_or("twin", "twin", api.cached, email)


@router.get("/emails/{name}")
def email(name: str):
    """Raw text of a demo email in shared/fixtures/emails (by name only, no paths)."""
    texts = api.emails()
    if name not in texts:
        raise HTTPException(404, f"no demo email {name!r}; known: {', '.join(texts)}")
    return {"name": name, "raw_text": texts[name]}
