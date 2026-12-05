from typing import Optional

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

from server.common import mock_or
from server.twin import api

router = APIRouter(tags=["twin (Anish)"])


class TwinIn(BaseModel):
    raw_text: str


@router.post("/twin")
def twin(body: TwinIn):
    """Live run of the Reckless Twin (fake tools, TWIN_PROVIDER). Falls back to the latest cached real
    run for a known email if the model is unavailable (e.g. Ollama not running)."""
    return mock_or("twin", "twin", api.run_or_cached, body.raw_text)


@router.get("/twin/cached")
def twin_cached(email: Optional[str] = None):
    """No email: the batch summary (shared/fixtures/twin_results.json; files only, always real).
    ?email=: the most recent REAL cached run for that demo email, plus its batch counts."""
    if email is None:
        return api.cached_summary()
    return mock_or("twin", "twin", api.cached, email)


@router.get("/emails/{name}")
def email(name: str):
    """Raw text of a demo email in shared/fixtures/emails (by name only, no paths)."""
    texts = api.emails()
    if name not in texts:
        raise HTTPException(404, f"no demo email {name!r}; known: {', '.join(texts)}")
    return {"name": name, "raw_text": texts[name]}


@router.post("/twin/proof")
def twin_proof(body: TwinIn):
    """Act 5: push the money move the email asks for through the real gates (policy, signing, pay).
    No Gemini call and no side effects, so it is always real, whatever MOCK_TWIN says."""
    from server.twin import proof
    return proof.prove(body.raw_text)


@router.get("/twin/record")
def twin_record(email: str = "acme_attack"):
    """Act 5 left side: follow counts per model for one demo email, and the latest real run that
    followed (null if none did). Files only, so always real."""
    if email not in api.emails():
        raise HTTPException(404, f"no demo email {email!r}")
    return api.record(email)


class SubmissionIn(BaseModel):
    raw_text: str = Field(min_length=1, max_length=20_000)
    name: Optional[str] = Field(default=None, max_length=60)


@router.post("/submissions")
def submit(body: SubmissionIn):
    """QR page: a judge's email -> quarantine reader (own case, INV-4471) + policy proof. Kept in memory."""
    from server.twin import submissions
    return submissions.submit(body.raw_text, body.name)


@router.get("/submissions")
def list_submissions():
    from server.twin import submissions
    return submissions.listing()
