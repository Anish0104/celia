"""Helpers every router uses."""
from fastapi import HTTPException

from shared import fixtures
from shared.config import mocked


def mock_or(module: str, fixture: str, real, *args, **kwargs):
    """Return the fixture when the module is mocked, else call the real function.
    Real functions that are not written yet raise NotImplementedError and become HTTP 501."""
    if mocked(module):
        return fixtures.load(fixture)
    try:
        return real(*args, **kwargs)
    except NotImplementedError as e:
        raise HTTPException(status_code=501, detail=f"{module}: not implemented yet ({e})")


def todo(owner: str, what: str):
    raise NotImplementedError(f"TODO({owner}): {what}")
