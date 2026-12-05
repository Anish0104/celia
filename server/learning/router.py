from fastapi import APIRouter

from server.learning import api

router = APIRouter(tags=["learning (Juvana)"])


@router.post("/outcomes")
def outcomes(body: dict):
    return api.score_outcome(body)


@router.post("/preferences")
def preferences(body: dict):
    return api.add_preference(body)
