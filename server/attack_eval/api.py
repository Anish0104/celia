"""attack_eval module. Owner: Navneet.

GET /attack-eval serves the cached result of `python -m server.attack_eval.run` (data/attack_eval.json).
Never runs Gemini during the demo.
"""
import json
from pathlib import Path

from server.common import todo

SUMMARY = Path(__file__).resolve().parents[2] / "data" / "attack_eval.json"


def results() -> dict:
    if not SUMMARY.exists():
        todo("Navneet", "run `python -m server.attack_eval.run` to create data/attack_eval.json")
    return json.loads(SUMMARY.read_text())
