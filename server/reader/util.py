"""Small helpers shared by Juvana's modules (reader, trust, learning, backtest)."""
from __future__ import annotations

import json
import os
import threading
import uuid
from datetime import datetime, timezone
from pathlib import Path

DATA = Path(__file__).resolve().parents[2] / "data"  # datasets + committed outputs
_lock = threading.Lock()


def state_dir() -> Path:
    """Runtime state (cases, trust state, outcomes, preferences). Tests point MV_STATE_DIR at a temp dir."""
    d = Path(os.getenv("MV_STATE_DIR") or DATA)
    d.mkdir(parents=True, exist_ok=True)
    return d


def now_iso() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def new_id(prefix: str) -> str:
    return f"{prefix}_{uuid.uuid4().hex[:10]}"


def append_jsonl(name: str, obj: dict) -> None:
    with _lock, open(state_dir() / name, "a") as f:
        f.write(json.dumps(obj, sort_keys=True) + "\n")


def read_jsonl(name: str) -> list[dict]:
    p = state_dir() / name
    if not p.exists():
        return []
    return [json.loads(line) for line in p.read_text().splitlines() if line.strip()]


def read_json(name: str, default=None):
    p = state_dir() / name
    return json.loads(p.read_text()) if p.exists() else default


def write_json(name: str, obj) -> None:
    p = state_dir() / name
    tmp = p.with_suffix(p.suffix + ".tmp")
    with _lock:
        tmp.write_text(json.dumps(obj, indent=2, sort_keys=True) + "\n")
        tmp.replace(p)


def log(type: str, case_id: str | None, actor: str, payload: dict) -> None:
    """ledger.log_event, never blocking: if the ledger fails, keep a local copy and note the fallback."""
    try:
        from shared.events import log_event
        log_event(type, case_id, actor, payload)
    except Exception as e:  # noqa: BLE001
        append_jsonl("events_fallback.jsonl", {"ts": now_iso(), "type": type, "case_id": case_id,
                                               "actor": actor, "payload": payload,
                                               "fallback_used": f"ledger unavailable: {e.__class__.__name__}"})


def fallback(case_id: str | None, actor: str, info: dict) -> None:
    log("fallback_used", case_id, actor, {**info, "fallback_used": True})
