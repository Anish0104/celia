"""Encrypted payee registry: verified customer bank accounts that even the database admin cannot read.

account_number and routing are encrypted ON THE CLIENT before they reach Atlas, with MongoDB
Queryable Encryption (equality queries, explicit encryption: no Enterprise crypt_shared library needed).
If the cluster refuses Queryable Encryption, MongoDB client-side field level encryption with the
deterministic algorithm is used instead (also equality-queryable); `mode` says which one is live.
Without MongoDB (local JSONL), accounts are stored as keyed hashes (mode "local_hmac").

check(): verified | mismatch | cooling_off (new or changed < 72 h) | unknown_customer.
The ledger only ever records the last 4 digits.

Master key: PAYEE_MASTER_KEY in .env (96 bytes, base64), created by `python -m server.ledger.setup_payees`.
"""
from __future__ import annotations

import base64
import hashlib
import hmac
import json
import os
from datetime import datetime, timedelta, timezone
from typing import Optional

COOLING_OFF_HOURS = 72
KEY_VAULT_DB, KEY_VAULT_COLL = "encryption", "__keyVault"
KEY_VAULT_NS = f"{KEY_VAULT_DB}.{KEY_VAULT_COLL}"
COLL = "payees"
META = "payees_meta"   # doc key in `watchers`: {mode, key ids}
FIELDS = ("account_number", "routing")

# Illustrative seed: Stripe's documented TEST bank numbers, not a real account.
SEED = [{"customer_id": "C-0042", "payee_name": "Acme Corp", "account_number": "000123456789",
         "routing": "110000000", "verified_days_ago": 90, "label": "illustrative (test bank numbers)"}]


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _iso(t: datetime) -> str:
    return t.strftime("%Y-%m-%dT%H:%M:%SZ")


def master_key() -> Optional[bytes]:
    raw = os.getenv("PAYEE_MASTER_KEY", "").strip()
    if not raw:
        return None
    k = base64.b64decode(raw)
    if len(k) != 96:
        raise ValueError("PAYEE_MASTER_KEY must be 96 bytes, base64")
    return k


def last4(s: str) -> str:
    s = "".join(ch for ch in str(s or "") if ch.isalnum())
    return s[-4:] if s else ""


def status_for(record: Optional[dict], matched: bool, now: Optional[datetime] = None) -> dict:
    """The decision, given the customer's record (or None) and whether account+routing matched."""
    now = now or _now()
    if record is None:
        return {"match": False, "status": "unknown_customer", "cooling_off_until": None}
    if not matched:
        return {"match": False, "status": "mismatch", "cooling_off_until": None}
    changed = datetime.strptime(record["changed_at"], "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=timezone.utc)
    until = changed + timedelta(hours=COOLING_OFF_HOURS)
    if now < until:
        return {"match": True, "status": "cooling_off", "cooling_off_until": _iso(until)}
    return {"match": True, "status": "verified", "cooling_off_until": None}


# ---------- MongoDB (encrypted)

class MongoRegistry:
    """Encrypted on the client. `app_uri` is the app's user (moneyverse_app); setup uses the admin."""

    def __init__(self, uri: str, key: bytes, db: Optional[str] = None):
        from server.ledger.store import live_blocked
        if live_blocked():
            raise RuntimeError("real MongoDB is off under pytest (LEDGER_LIVE_IN_TESTS=1 to allow)")
        from bson.codec_options import CodecOptions
        from bson.binary import STANDARD
        from pymongo import MongoClient
        from pymongo.encryption import ClientEncryption
        from pymongo.encryption_options import AutoEncryptionOpts
        self.kms = {"local": {"key": key}}
        self.dbname = db or os.getenv("MONGODB_DB", "moneyverse")
        self.plain = MongoClient(uri, serverSelectionTimeoutMS=8000)
        self.enc_client = MongoClient(uri, serverSelectionTimeoutMS=8000, auto_encryption_opts=AutoEncryptionOpts(
            self.kms, KEY_VAULT_NS, bypass_query_analysis=True))
        self.ce = ClientEncryption(self.kms, KEY_VAULT_NS, self.plain, CodecOptions(uuid_representation=STANDARD))
        self._meta = None

    # meta lives in the ledger's `watchers` collection (plain, no account data)
    def meta(self) -> dict:
        if self._meta is None:
            d = self.plain[self.dbname]["watchers"].find_one({"_key": META}, {"_id": 0}) or {}
            self._meta = d
        return self._meta

    @property
    def mode(self) -> str:
        return self.meta().get("mode") or "not_set_up"

    def _key_id(self, field: str):
        from bson.binary import Binary, UUID_SUBTYPE
        return Binary(bytes.fromhex(self.meta()["key_ids"][field]), UUID_SUBTYPE)

    def _enc(self, field: str, value: str, query: bool = False):
        from pymongo.encryption import Algorithm, QueryType
        if self.mode == "queryable_encryption":
            return self.ce.encrypt(value, Algorithm.INDEXED, key_id=self._key_id(field),
                                   query_type=QueryType.EQUALITY if query else None, contention_factor=0)
        return self.ce.encrypt(value, Algorithm.AEAD_AES_256_CBC_HMAC_SHA_512_Deterministic,
                               key_id=self._key_id(field))

    def _coll(self):
        c = self.enc_client if self.mode == "queryable_encryption" else self.plain
        return c[self.dbname][COLL]

    # ---- setup (admin)
    def setup(self) -> str:
        """Create the key vault index, the encrypted collection (QE, else CSFLE), and store the mode."""
        db = self.plain[self.dbname]
        self.plain[KEY_VAULT_DB][KEY_VAULT_COLL].create_index(
            "keyAltNames", unique=True, partialFilterExpression={"keyAltNames": {"$exists": True}})
        meta = db["watchers"].find_one({"_key": META}) or {}
        if meta.get("mode"):
            self._meta = None
            return meta["mode"]
        try:
            if COLL in db.list_collection_names():
                db.drop_collection(COLL)
            ef = {"fields": [{"path": f, "bsonType": "string", "queries": [{"queryType": "equality"}]}
                             for f in FIELDS]}
            _, ef_out = self.ce.create_encrypted_collection(db, COLL, ef, kms_provider="local")
            key_ids = {f["path"]: bytes(f["keyId"]).hex() for f in ef_out["fields"]}
            mode = "queryable_encryption"
        except Exception as e:  # noqa: BLE001 - tier or server without QE: use deterministic CSFLE
            key_ids = {f: bytes(self.ce.create_data_key("local")).hex() for f in FIELDS}
            mode = "csfle_deterministic"
            meta_reason = f"{type(e).__name__}: {e}"[:300]
        doc = {"_key": META, "mode": mode, "key_ids": key_ids, "created_at": _iso(_now())}
        if mode == "csfle_deterministic":
            doc["qe_refused"] = meta_reason
        db["watchers"].replace_one({"_key": META}, doc, upsert=True)
        self._meta = None
        return mode

    # ---- writes (admin: seed / register)
    def put(self, customer_id: str, payee_name: str, account_number: str, routing: str,
            changed_at: datetime, verified_at: Optional[datetime], label: Optional[str] = None) -> None:
        c = self._coll()
        c.delete_many({"customer_id": customer_id})
        c.insert_one({"customer_id": customer_id, "payee_name": payee_name,
                      "account_number": self._enc("account_number", account_number),
                      "routing": self._enc("routing", routing),
                      "account_last4": last4(account_number),
                      "verified_at": _iso(verified_at) if verified_at else None,
                      "changed_at": _iso(changed_at), "label": label})

    # ---- reads (app)
    def record(self, customer_id: str) -> Optional[dict]:
        return self.plain[self.dbname][COLL].find_one(
            {"customer_id": customer_id}, {"_id": 0, "customer_id": 1, "payee_name": 1, "verified_at": 1,
                                           "changed_at": 1, "account_last4": 1, "label": 1})

    def matches(self, customer_id: str, account_number: str, routing: str) -> bool:
        q = {"customer_id": customer_id, "account_number": self._enc("account_number", account_number, True),
             "routing": self._enc("routing", routing, True)}
        return self._coll().find_one(q, {"_id": 0, "customer_id": 1}) is not None

    def raw(self) -> list[dict]:
        """Exactly what the database stores, read WITHOUT the key: the account fields are ciphertext."""
        out = []
        for d in self.plain[self.dbname][COLL].find({}, {"_id": 0, "__safeContent__": 0}):
            row = {}
            for k, v in d.items():
                if hasattr(v, "subtype"):  # BSON Binary (encrypted field)
                    b = bytes(v)
                    row[k] = {"bson_type": f"BinData subtype {v.subtype} (encrypted)", "bytes": len(b),
                              "base64_start": base64.b64encode(b[:24]).decode() + "..."}
                else:
                    row[k] = v
            out.append(row)
        return out


# ---------- local (no MongoDB): keyed hashes

class LocalRegistry:
    mode = "local_hmac"

    def __init__(self, key: bytes, path):
        self.key, self.path = key, path

    def _h(self, field: str, value: str) -> str:
        return hmac.new(self.key, f"{field}:{value}".encode(), hashlib.sha256).hexdigest()

    def _all(self) -> dict:
        return json.loads(self.path.read_text()) if self.path.exists() else {}

    def setup(self) -> str:
        return self.mode

    def put(self, customer_id, payee_name, account_number, routing, changed_at, verified_at, label=None):
        d = self._all()
        d[customer_id] = {"customer_id": customer_id, "payee_name": payee_name,
                          "account_number": self._h("account_number", account_number),
                          "routing": self._h("routing", routing), "account_last4": last4(account_number),
                          "verified_at": _iso(verified_at) if verified_at else None,
                          "changed_at": _iso(changed_at), "label": label}
        self.path.write_text(json.dumps(d, indent=2))

    def record(self, customer_id):
        r = self._all().get(customer_id)
        return {k: v for k, v in r.items() if k not in FIELDS} if r else None

    def matches(self, customer_id, account_number, routing) -> bool:
        r = self._all().get(customer_id)
        return bool(r) and hmac.compare_digest(r["account_number"], self._h("account_number", account_number)) \
            and hmac.compare_digest(r["routing"], self._h("routing", routing))

    def raw(self):
        return list(self._all().values())


def seed(reg, now: Optional[datetime] = None) -> int:
    now = now or _now()
    for s in SEED:
        t = now - timedelta(days=s["verified_days_ago"])
        reg.put(s["customer_id"], s["payee_name"], s["account_number"], s["routing"], t, t, s["label"])
    return len(SEED)
