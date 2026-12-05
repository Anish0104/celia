"""Load fixture JSON from shared/fixtures/."""
import json
from pathlib import Path

DIR = Path(__file__).parent / "fixtures"


def load(name: str):
    return json.loads((DIR / f"{name}.json").read_text())


def text(rel: str) -> str:
    return (DIR / rel).read_text()
