"""Hash chain math. Pure functions, no storage.

hash = sha256(prev_hash + canonical({seq, ts, type, case_id, actor, payload}))   (docs/CONTRACTS.md §6)
"""
from __future__ import annotations

import json

from shared.canonical import canonical_json, sha256_hex

GENESIS = "0" * 64
BODY_KEYS = ("seq", "ts", "type", "case_id", "actor", "payload")


def clean(obj):
    """Plain JSON (what we hash is exactly what we store, in Mongo or a file)."""
    return json.loads(json.dumps(obj, default=str))


def event_hash(prev_hash: str, event: dict) -> str:
    return sha256_hex(prev_hash + canonical_json({k: event.get(k) for k in BODY_KEYS}))


def verify_chain(events: list[dict]) -> dict:
    """Recompute the chain in seq order. Returns {"ok", "first_bad_seq", "reason"}."""
    prev, expected = GENESIS, 1
    for e in sorted(events, key=lambda e: e.get("seq", 0)):
        seq = e.get("seq")
        if seq != expected:
            return {"ok": False, "first_bad_seq": min(seq or expected, expected), "reason": "missing_or_extra_seq"}
        if e.get("prev_hash") != prev:
            return {"ok": False, "first_bad_seq": seq, "reason": "prev_hash_mismatch"}
        if e.get("hash") != event_hash(prev, e):
            return {"ok": False, "first_bad_seq": seq, "reason": "hash_mismatch"}
        prev, expected = e["hash"], expected + 1
    return {"ok": True, "first_bad_seq": None, "reason": None}
