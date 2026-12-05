from fastapi import APIRouter

from server.attack_eval import api
from server.common import mock_or

router = APIRouter(tags=["attack eval (Navneet)"])


@router.get("/attack-eval")
def attack_eval():
    return mock_or("attack_eval", "attack_eval", api.results)
