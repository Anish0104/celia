"""Start a fresh ledger for the demo, keeping the old one as an archive (dry run by default):

    python -m server.ledger.fresh_ledger            # shows what it would do
    python -m server.ledger.fresh_ledger --apply    # does it, with the admin user

1. Copies every event and checkpoint into events_archive_<UTC time> / checkpoints_archive_<UTC time>.
2. Clears `events` and `checkpoints` (the collections, validators, indexes and the app role stay).
3. The new chain starts with a `ledger_reset` event that names the archive, then a signed checkpoint.
Decisions, news, payees, open cases and the watcher's place are not touched.
"""
from __future__ import annotations

import os
import sys
from datetime import datetime, timezone


def archive_and_clear(db, stamp: str) -> dict:
    out = {}
    for name in ("events", "checkpoints"):
        docs = list(db[name].find({}, {"_id": 0}))
        target = f"{name}_archive_{stamp}"
        if docs:
            db[target].insert_many(docs)
        if db[target].count_documents({}) != len(docs):
            raise RuntimeError(f"archive of {name} is incomplete: nothing was cleared")
        out[name] = {"archived_to": target, "count": len(docs)}
    for name in ("events", "checkpoints"):
        db[name].delete_many({})
    return out


def main(argv: list[str]) -> int:
    from dotenv import load_dotenv
    load_dotenv()
    os.environ["MOCK_LEDGER"] = "0"  # the new chain goes to the real ledger even when .env has MOCK=1
    from pymongo import MongoClient
    from server.ledger import api
    admin_uri = os.getenv("MONGODB_ADMIN_URI", "").strip()
    if not admin_uri:
        print("MONGODB_ADMIN_URI is not set")
        return 1
    db = MongoClient(admin_uri, serverSelectionTimeoutMS=8000)[os.getenv("MONGODB_DB", "moneyverse")]
    n_ev, n_cp = db.events.count_documents({}), db.checkpoints.count_documents({})
    stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    print(f"current ledger: {n_ev} events, {n_cp} checkpoints")
    print(f"would archive to events_archive_{stamp} / checkpoints_archive_{stamp}, then start a new chain")
    if "--apply" not in argv:
        print("dry run: nothing changed. Run again with --apply. Stop the API server first.")
        return 0
    out = archive_and_clear(db, stamp)
    api.reset_store()
    e = api.log_event("ledger_reset", None, "ledger", {
        "reason": "fresh ledger for the demo (old chain archived, not deleted)",
        "archived_events": out["events"], "archived_checkpoints": out["checkpoints"]})
    if e.get("seq") is None:
        print(f"WARNING: the ledger_reset event was not written to MongoDB: {e.get('fallback_used') or e}")
    cp = api.checkpoint()
    v = api.verify()
    print(f"archived: {out}")
    print(f"new chain: seq {e.get('seq')} ledger_reset, checkpoint at seq {cp['seq'] if cp else None}")
    print(f"verify: ok={v['ok']} events={v['n_events']} checkpoints_checked={v['checkpoints_checked']}")
    return 0 if v["ok"] else 2


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
