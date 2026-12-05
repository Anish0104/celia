from fastapi import APIRouter
from fastapi.responses import JSONResponse

from server.learning import api

router = APIRouter(tags=["learning (Juvana)"])


@router.post("/outcomes")
def outcomes(body: dict):
    try:
        return api.score_outcome(body)
    except api.LearningError as e:
        return JSONResponse(status_code=e.status, content=e.body)


@router.post("/preferences")
def preferences(body: dict):
    try:
        return api.add_preference(body)
    except api.LearningError as e:
        return JSONResponse(status_code=e.status, content=e.body)
