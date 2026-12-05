"""MongoDB guards for the ledger: the database itself keeps history append-only.

Two layers:
1. Prevent: the app's database user has a custom role (moneyverse_app) that may only find + insert on
   `events` and `checkpoints`, never update or delete. Only a separate admin user can edit, and that
   is the tamper demo.
2. Validate: $jsonSchema validators make MongoDB reject any event without a seq and a 64-hex hash and
   prev_hash, and any checkpoint without a 128-hex Ed25519 signature.
The hash chain and signed checkpoints are still the detector: anything the admin forces through is caught.

Set up once (admin URI):   python -m server.ledger.setup_atlas
"""
from __future__ import annotations

HEX64 = "^[0-9a-f]{64}$"
HEX128 = "^[0-9a-f]{128}$"

EVENT_SCHEMA = {"$jsonSchema": {
    "bsonType": "object",
    "required": ["seq", "event_id", "ts", "type", "actor", "payload", "prev_hash", "hash"],
    "properties": {
        "seq": {"bsonType": ["int", "long"], "minimum": 1},
        "event_id": {"bsonType": "string", "pattern": "^evt_"},
        "ts": {"bsonType": "string"},
        "type": {"bsonType": "string"},
        "case_id": {"bsonType": ["string", "null"]},
        "actor": {"bsonType": "string"},
        "payload": {"bsonType": "object"},
        "prev_hash": {"bsonType": "string", "pattern": HEX64},
        "hash": {"bsonType": "string", "pattern": HEX64},
    }}}

CHECKPOINT_SCHEMA = {"$jsonSchema": {
    "bsonType": "object",
    "required": ["seq", "head_hash", "signature", "public_key"],
    "properties": {
        "seq": {"bsonType": ["int", "long"], "minimum": 1},
        "head_hash": {"bsonType": "string", "pattern": HEX64},
        "signature": {"bsonType": "string", "pattern": HEX128},
        "public_key": {"bsonType": "string", "pattern": HEX64},
    }}}

# The custom role for the app user, as Atlas shows it (Database & Network Access -> Custom Roles).
APP_ROLE = {
    "name": "moneyverse_app",
    "privileges": [
        {"collection": "events", "actions": ["find", "insert", "changeStream"]},
        {"collection": "checkpoints", "actions": ["find", "insert"]},
        {"collection": "news", "actions": ["find", "insert", "update", "remove", "changeStream"]},
        {"collection": "decisions", "actions": ["find", "insert", "update", "remove"]},
        {"collection": "open_cases", "actions": ["find", "insert", "update", "remove"]},
        {"collection": "watchers", "actions": ["find", "insert", "update"]},
    ],
}


def setup(db) -> dict:
    """Admin only: create the collections with validators (or add them), and the indexes."""
    out = {}
    existing = set(db.list_collection_names())
    for name, schema in (("events", EVENT_SCHEMA), ("checkpoints", CHECKPOINT_SCHEMA)):
        if name in existing:
            db.command("collMod", name, validator=schema, validationLevel="strict", validationAction="error")
            out[name] = "validator added"
        else:
            db.create_collection(name, validator=schema, validationLevel="strict", validationAction="error")
            out[name] = "created with validator"
    db.events.create_index("seq", unique=True)
    db.checkpoints.create_index("seq")
    return out


def describe(e: Exception) -> dict:
    """A MongoDB refusal, in words for the UI."""
    code = getattr(e, "code", None)
    details = getattr(e, "details", None) or {}
    msg = str(details.get("errmsg") or e)
    # Atlas answers role refusals with code 8000 ("user is not allowed to do action ..."), mongod with 13
    if code == 13 or (code == 8000 and "not allowed to do action" in msg):
        why = "not authorized (role)"
    elif code == 121:
        why = "failed validation (schema)"
    else:
        why = f"code {code}" if code is not None else type(e).__name__
    return {"result": "refused", "by": "mongodb", "why": why, "code": code,
            "error": msg[:200]}


def _refused(fn) -> dict:
    """Run one forbidden write. 'refused' if MongoDB rejects it (role or validator), else 'ALLOWED'."""
    from pymongo.errors import OperationFailure, WriteError
    try:
        r = fn()
        return {"result": "ALLOWED", "detail": str(getattr(r, "raw_result", r))[:200]}
    except (OperationFailure, WriteError) as e:
        return describe(e)


def probe(app_db, admin_db=None) -> dict:
    """What the APP user is allowed to do to history. Every line should say 'refused'.
    If an insert unexpectedly gets through, the admin removes it right away so the chain stays intact."""
    head = app_db.events.find_one({}, {"_id": 0, "seq": 1}, sort=[("seq", -1)])
    seq = head["seq"] if head else 1
    out = {
        "edit_event": _refused(lambda: app_db.events.update_one({"seq": seq}, {"$set": {"payload.note": "edited"}})),
        "delete_event": _refused(lambda: app_db.events.delete_one({"seq": seq})),
        "edit_checkpoint": _refused(lambda: app_db.checkpoints.update_one({}, {"$set": {"head_hash": "0" * 64}})),
    }
    bad = {"seq": 10_000_000, "event_id": "evt_probe", "ts": "x", "type": "probe", "actor": "probe",
           "payload": {}, "prev_hash": "not-a-hash", "hash": "not-a-hash"}
    out["insert_event_without_valid_hash"] = _refused(lambda: app_db.events.insert_one(dict(bad)))
    if out["insert_event_without_valid_hash"]["result"] == "ALLOWED" and admin_db is not None:
        admin_db.events.delete_one({"event_id": "evt_probe"})
        out["insert_event_without_valid_hash"]["cleaned_up_by_admin"] = True
    out["all_refused"] = all(v["result"] == "refused" for v in out.values() if isinstance(v, dict))
    return out
