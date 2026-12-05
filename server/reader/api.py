"""reader module. Owner: Juvana."""
from shared import fixtures
from shared.config import mocked
from server.common import todo


def read(channel: str, raw_text: str) -> dict:
    """Quarantined read: raw text -> Case (form fields only). See docs/agents/JUVANA.md."""
    if mocked("reader"):
        return fixtures.load("case")
    todo("Juvana", "run extraction in the sandbox, look up invoice from our records, raise flags")


def get_case(case_id: str) -> dict:
    if mocked("reader"):
        return fixtures.load("case")
    todo("Juvana", "load case by id")
