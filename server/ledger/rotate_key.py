"""Rotate the ledger signing key without breaking history:   python -m server.ledger.rotate_key

1. The current key is retired: its PUBLIC key is added to LEDGER_RETIRED_KEYS with the current head seq,
   so the checkpoints it already signed stay valid (and only those).
2. A new Ed25519 key replaces LEDGER_SIGNING_KEY in .env (written to the file, never printed).
3. The new key signs a checkpoint at the head right away, and a ledger_key_rotated event records it.
4. The chain is verified. Only public keys are printed.
Restart the API afterwards so it loads the new key.
"""
import os
import re
import sys
from pathlib import Path

from dotenv import load_dotenv

ENV = Path(__file__).resolve().parents[2] / ".env"


def _set_line(text: str, name: str, value: str) -> str:
    line = f"{name}={value}"
    if re.search(rf"^\s*{name}\s*=.*$", text, flags=re.M):
        return re.sub(rf"^\s*{name}\s*=.*$", lambda m: line, text, count=1, flags=re.M)
    return text.rstrip("\n") + "\n" + line + "\n"


def main() -> int:
    load_dotenv(ENV)  # here, not at import: tests import this module
    from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
    os.environ["MOCK_LEDGER"] = "0"
    from server.ledger import api, keys
    if not os.getenv("LEDGER_SIGNING_KEY", "").strip():
        print("LEDGER_SIGNING_KEY is not set in .env: nothing to rotate (run python -m server.ledger.keygen)")
        return 1
    old_key, _ = keys.signing_key()
    old_pub = keys.public_hex(old_key)
    before = api.verify()
    if not before["ok"]:
        print(f"The chain does not verify before rotation ({before}). Repair it first: POST /ledger/repair")
        return 1
    head = api.store().last()
    head_seq = head["seq"] if head else 0
    new_key = Ed25519PrivateKey.generate()
    new_pub = keys.public_hex(new_key)

    retired = os.getenv("LEDGER_RETIRED_KEYS", "").strip()
    retired = ",".join(x for x in (retired, f"{old_pub}:{head_seq}") if x)
    text = ENV.read_text()
    text = _set_line(text, "LEDGER_SIGNING_KEY", keys.seed_hex(new_key))
    text = _set_line(text, "LEDGER_RETIRED_KEYS", retired)
    ENV.write_text(text)
    os.environ["LEDGER_SIGNING_KEY"] = keys.seed_hex(new_key)
    os.environ["LEDGER_RETIRED_KEYS"] = retired
    keys.signing_key.cache_clear()

    api.log_event("ledger_key_rotated", None, "ledger",
                  {"old_public_key": old_pub, "new_public_key": new_pub, "retired_up_to_seq": head_seq})
    cp = api.checkpoint()
    after = api.verify()
    print(f"backend:            {api.backend()}")
    print(f"old public key:     {old_pub}  (trusted for checkpoints up to seq {head_seq})")
    print(f"new public key:     {new_pub}")
    print(f"new checkpoint:     seq {cp['seq'] if cp else None}")
    print(f"chain after:        ok={after['ok']} first_bad_seq={after['first_bad_seq']} "
          f"checkpoints_checked={after['checkpoints_checked']}")
    print(".env updated (LEDGER_SIGNING_KEY, LEDGER_RETIRED_KEYS). Restart the API to load the new key.")
    return 0 if after["ok"] else 2


if __name__ == "__main__":
    sys.exit(main())
