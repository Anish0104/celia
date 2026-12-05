"""Ed25519 key for signed checkpoints. The private key comes from LEDGER_SIGNING_KEY and is never
stored in MongoDB. Without it, a local dev key is kept in server/ledger/.dev_signing_key (gitignored).

Make a key:  python -m server.ledger.keygen
"""
from __future__ import annotations

import base64
import os
from functools import lru_cache
from pathlib import Path

from cryptography.exceptions import InvalidSignature
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey, Ed25519PublicKey

from shared.canonical import canonical_json


def _dev_key_file() -> Path:
    return Path(os.getenv("LEDGER_DEV_KEY_FILE") or Path(__file__).parent / ".dev_signing_key")


def _parse(raw: str) -> Ed25519PrivateKey:
    raw = raw.strip()
    if "BEGIN" in raw:
        return serialization.load_pem_private_key(raw.encode(), password=None)
    try:
        seed = bytes.fromhex(raw)
    except ValueError:
        seed = base64.b64decode(raw)
    if len(seed) != 32:
        raise ValueError("LEDGER_SIGNING_KEY must be a 32-byte Ed25519 seed (64 hex chars or base64)")
    return Ed25519PrivateKey.from_private_bytes(seed)


def seed_hex(key: Ed25519PrivateKey) -> str:
    return key.private_bytes(serialization.Encoding.Raw, serialization.PrivateFormat.Raw,
                             serialization.NoEncryption()).hex()


def public_hex(key: Ed25519PrivateKey) -> str:
    return key.public_key().public_bytes(serialization.Encoding.Raw, serialization.PublicFormat.Raw).hex()


@lru_cache(maxsize=1)
def signing_key() -> tuple[Ed25519PrivateKey, str]:
    """(key, source) where source is "env" or "dev"."""
    env = os.getenv("LEDGER_SIGNING_KEY", "")
    if env.strip():
        return _parse(env), "env"
    f = _dev_key_file()
    if f.exists():
        return _parse(f.read_text()), "dev"
    key = Ed25519PrivateKey.generate()
    f.parent.mkdir(parents=True, exist_ok=True)
    f.write_text(seed_hex(key) + "\n")
    return key, "dev"


def checkpoint_message(seq: int, head_hash: str) -> bytes:
    return canonical_json({"head_hash": head_hash, "seq": seq}).encode()


def sign(seq: int, head_hash: str) -> dict:
    key, source = signing_key()
    return {"signature": key.sign(checkpoint_message(seq, head_hash)).hex(),
            "public_key": public_hex(key), "key_source": source}


def retired_keys() -> dict[str, int]:
    """LEDGER_RETIRED_KEYS="pubhex:max_seq,...": keys we used before a rotation. Each is trusted only for
    checkpoints up to the seq where it was retired (the new key signed the head at that moment)."""
    out = {}
    for item in os.getenv("LEDGER_RETIRED_KEYS", "").split(","):
        if ":" in item:
            pub, seq = item.strip().rsplit(":", 1)
            try:
                out[pub.strip().lower()] = int(seq)
            except ValueError:
                continue
    return out


def verify_signature(cp: dict) -> bool:
    """True if the checkpoint is signed by our current key, or by a retired key for a checkpoint made
    before that key was retired. Any other key (a re-signed forgery) fails."""
    key, _ = signing_key()
    pub = (cp.get("public_key") or "").lower()
    if pub != public_hex(key):
        limit = retired_keys().get(pub)
        if limit is None or int(cp.get("seq", 0)) > limit:
            return False
    try:
        Ed25519PublicKey.from_public_bytes(bytes.fromhex(cp["public_key"])).verify(
            bytes.fromhex(cp.get("signature", "")), checkpoint_message(cp["seq"], cp["head_hash"]))
        return True
    except (InvalidSignature, ValueError, KeyError):
        return False
