"""ledger module. Owner: Navneet."""
"""Ledger entry points. The mock appends to data/events.jsonl (no chain).
Navneet replaces it with MongoDB + hash chain + signed checkpoints. Signatures are LOCKED."""
import json
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Optional

from shared import fixtures
from shared.config import mocked
from server.common import todo

DATA = Path(__file__).resolve().parents[2] / "data"


def _now() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def _append(name: str, obj: dict) -> None:
    DATA.mkdir(exist_ok=True)
    with open(DATA / name, "a") as f:
        f.write(json.dumps(obj) + "\n")


def log_event(type: str, case_id: Optional[str], actor: str, payload: dict) -> dict:
    if mocked("ledger"):
        e = {"ts": _now(), "type": type, "case_id": case_id, "actor": actor, "payload": payload,
             "mock": True, "t": time.time()}
        _append("events.jsonl", e)
        return e
    todo("Navneet", "MongoDB insert with seq + prev_hash + hash")


def insert_news(doc: dict) -> None:
    if mocked("ledger"):
        _append("news.jsonl", doc)
        return None
    todo("Navneet", "insert into news collection (change stream re-runs decide)")


def get_ledger(case_id: Optional[str] = None) -> dict:
    if mocked("ledger"):
        return fixtures.load("ledger")
    todo("Navneet", "read events + verify chain + latest checkpoint")


def tamper(seq: int, field: str, value) -> dict:
    if mocked("ledger"):
        return fixtures.load("ledger_tampered")
    todo("Navneet", "DEMO ONLY: edit stored event directly, return verify result")
