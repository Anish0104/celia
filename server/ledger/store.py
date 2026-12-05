"""Ledger storage. MongoDB Atlas when MONGODB_URI is set and reachable; otherwise JSONL files in the
state dir (data/, or MV_STATE_DIR in tests). Both hold the same hash chain.

MongoDB access lives ONLY in server/ledger/ (AGENTS.md §5).
"""
from __future__ import annotations

import json
import os
import threading
from pathlib import Path

DATA = Path(__file__).resolve().parents[2] / "data"
EVENTS_FILE = "ledger.jsonl"
CHECKPOINTS_FILE = "ledger_checkpoints.jsonl"  # the JSONL ledger's own checkpoints
MONGO_CHECKPOINTS_COPY = "checkpoints.jsonl"   # off-database copy of the MongoDB checkpoints
NEWS_FILE = "news.jsonl"


class DuplicateSeq(Exception):
    pass


def live_blocked() -> bool:
    """Under pytest, never connect to a real MongoDB (the developer's .env points at Atlas).
    LEDGER_LIVE_IN_TESTS=1 allows it on purpose."""
    return bool(os.getenv("PYTEST_CURRENT_TEST")) and os.getenv("LEDGER_LIVE_IN_TESTS") != "1"


def state_dir() -> Path:
    d = Path(os.getenv("MV_STATE_DIR") or DATA)
    d.mkdir(parents=True, exist_ok=True)
    return d


def _read_jsonl(p: Path) -> list[dict]:
    if not p.exists():
        return []
    out = []
    for line in p.read_text().splitlines():
        if line.strip():
            try:
                out.append(json.loads(line))
            except json.JSONDecodeError:
                continue
    return out


def append_jsonl(name: str, obj: dict) -> None:
    with open(state_dir() / name, "a") as f:
        f.write(json.dumps(obj, sort_keys=True) + "\n")


class JsonlStore:
    name = "jsonl"

    def __init__(self):
        self._lock = threading.RLock()

    def _p(self, name: str) -> Path:
        return state_dir() / name

    def events(self) -> list[dict]:
        with self._lock:
            return sorted(_read_jsonl(self._p(EVENTS_FILE)), key=lambda e: e.get("seq", 0))

    def last(self) -> dict | None:
        ev = self.events()
        return ev[-1] if ev else None

    def get(self, seq: int) -> dict | None:
        return next((e for e in self.events() if e.get("seq") == seq), None)

    def events_after(self, seq: int) -> list[dict]:
        return [e for e in self.events() if e.get("seq", 0) > seq]

    def append(self, event: dict) -> None:
        with self._lock:
            last = self.last()
            if last and last["seq"] >= event["seq"]:
                raise DuplicateSeq(event["seq"])
            append_jsonl(EVENTS_FILE, event)

    def replace(self, seq: int, event: dict) -> None:
        """Rewrite one stored event in place (tamper demo / repair). Bypasses the chain on purpose."""
        with self._lock:
            ev = [event if e.get("seq") == seq else e for e in self.events()]
            p = self._p(EVENTS_FILE)
            tmp = p.with_suffix(".tmp")
            tmp.write_text("".join(json.dumps(e, sort_keys=True) + "\n" for e in ev))
            tmp.replace(p)

    def checkpoints(self) -> list[dict]:
        return sorted(_read_jsonl(self._p(CHECKPOINTS_FILE)), key=lambda c: c.get("seq", 0))

    def add_checkpoint(self, cp: dict) -> None:
        append_jsonl(CHECKPOINTS_FILE, cp)

    def insert_news(self, doc: dict) -> None:
        append_jsonl(NEWS_FILE, doc)

    def put_doc(self, collection: str, key: str, doc: dict) -> None:
        with self._lock:
            p = self._p(f"{collection}.json")
            data = json.loads(p.read_text()) if p.exists() else {}
            data[key] = doc
            tmp = p.with_suffix(".tmp")
            tmp.write_text(json.dumps(data, sort_keys=True))
            tmp.replace(p)

    def get_doc(self, collection: str, key: str) -> dict | None:
        p = self._p(f"{collection}.json")
        return (json.loads(p.read_text()) if p.exists() else {}).get(key)

    def news(self) -> list[dict]:
        return _read_jsonl(self._p(NEWS_FILE))

    def delete_news(self, label: str) -> int:
        with self._lock:
            docs = self.news()
            keep = [d for d in docs if d.get("label") != label]
            p = self._p(NEWS_FILE)
            if p.exists():
                tmp = p.with_suffix(".tmp")
                tmp.write_text("".join(json.dumps(d, sort_keys=True) + "\n" for d in keep))
                tmp.replace(p)
            return len(docs) - len(keep)

    def clear_docs(self, collection: str) -> int:
        with self._lock:
            p = self._p(f"{collection}.json")
            if not p.exists():
                return 0
            n = len(json.loads(p.read_text()))
            p.write_text("{}")
            return n


class MongoStore:
    name = "mongodb"

    def __init__(self, uri: str, db: str | None = None, client=None):
        if client is None:
            if live_blocked():
                raise RuntimeError("real MongoDB is off under pytest (LEDGER_LIVE_IN_TESTS=1 to allow)")
            from pymongo import MongoClient
            client = MongoClient(uri, serverSelectionTimeoutMS=3000, connectTimeoutMS=3000)
            client.admin.command("ping")  # fail fast if Atlas is unreachable
        self.client = client
        self.db = client[db or os.getenv("MONGODB_DB", "moneyverse")]
        try:  # the restricted app user may not create indexes: setup_atlas does it with the admin user
            self.db.events.create_index("seq", unique=True)
            self.db.checkpoints.create_index("seq")
        except Exception:  # noqa: BLE001
            pass
        self._lock = threading.RLock()

    def events(self) -> list[dict]:
        return list(self.db.events.find({}, {"_id": 0}).sort("seq", 1))

    def last(self) -> dict | None:
        return self.db.events.find_one({}, {"_id": 0}, sort=[("seq", -1)])

    def get(self, seq: int) -> dict | None:
        return self.db.events.find_one({"seq": seq}, {"_id": 0})

    def events_after(self, seq: int) -> list[dict]:
        return list(self.db.events.find({"seq": {"$gt": seq}}, {"_id": 0}).sort("seq", 1))

    def append(self, event: dict) -> None:
        from pymongo.errors import DuplicateKeyError
        try:
            self.db.events.insert_one(dict(event))  # copy: insert_one adds _id
        except DuplicateKeyError:
            raise DuplicateSeq(event["seq"])

    def replace(self, seq: int, event: dict) -> None:
        self.db.events.replace_one({"seq": seq}, dict(event))

    def checkpoints(self) -> list[dict]:
        return list(self.db.checkpoints.find({}, {"_id": 0}).sort("seq", 1))

    def add_checkpoint(self, cp: dict) -> None:
        self.db.checkpoints.insert_one(dict(cp))
        append_jsonl(MONGO_CHECKPOINTS_COPY, cp)  # copy kept outside the database

    def insert_news(self, doc: dict) -> None:
        self.db.news.insert_one(dict(doc))

    def put_doc(self, collection: str, key: str, doc: dict) -> None:
        self.db[collection].replace_one({"_key": key}, {**doc, "_key": key}, upsert=True)

    def get_doc(self, collection: str, key: str) -> dict | None:
        d = self.db[collection].find_one({"_key": key}, {"_id": 0})
        if d:
            d.pop("_key", None)
        return d

    def news(self) -> list[dict]:
        return list(self.db.news.find({}, {"_id": 0}))

    def delete_news(self, label: str) -> int:
        return self.db.news.delete_many({"label": label}).deleted_count

    def clear_docs(self, collection: str) -> int:
        return self.db[collection].delete_many({}).deleted_count
