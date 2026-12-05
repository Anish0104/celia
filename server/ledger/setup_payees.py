"""One-time setup of the encrypted payee registry on Atlas, then a live check:

    python -m server.ledger.setup_payees

1. Creates PAYEE_MASTER_KEY in .env if missing (96 random bytes, base64; never printed).
2. With the admin user: key vault index, the `payees` collection with Queryable Encryption on
   account_number and routing (falls back to deterministic client-side encryption if refused), and
   Acme's verified account (Stripe's test bank numbers).
3. With the app user: the right account -> verified, a different one -> mismatch, and what the
   database stores (ciphertext).
"""
import base64
import json
import os
import re
import sys
from pathlib import Path

from dotenv import load_dotenv

ENV = Path(__file__).resolve().parents[2] / ".env"


def _ensure_master_key() -> bool:
    if os.getenv("PAYEE_MASTER_KEY", "").strip():
        return False
    k = base64.b64encode(os.urandom(96)).decode()
    text = ENV.read_text() if ENV.exists() else ""
    line = f"PAYEE_MASTER_KEY={k}"
    text = re.sub(r"^\s*PAYEE_MASTER_KEY\s*=.*$", line, text, flags=re.M) if re.search(
        r"^\s*PAYEE_MASTER_KEY\s*=", text, flags=re.M) else text.rstrip("\n") + "\n" + line + "\n"
    ENV.write_text(text)
    os.environ["PAYEE_MASTER_KEY"] = k
    return True


def main() -> int:
    load_dotenv(ENV)  # here, not at import: tests import this module
    from server.ledger import payees as P
    if not os.getenv("MONGODB_URI", "").strip():
        print("MONGODB_URI is not set")
        return 1
    print("master key:", "created in .env" if _ensure_master_key() else "already in .env")
    key = P.master_key()
    admin_uri = (os.getenv("MONGODB_ADMIN_URI") or os.getenv("MONGODB_URI")).strip()
    admin = P.MongoRegistry(admin_uri, key)
    mode = admin.setup()
    print("encryption mode:", mode, f"({admin.meta().get('qe_refused')})" if admin.meta().get("qe_refused") else "")
    print("seeded:", P.seed(admin), "verified account (Acme, illustrative test numbers)")
    app = P.MongoRegistry(os.environ["MONGODB_URI"].strip(), key)
    s = P.SEED[0]
    try:
        good = P.status_for(app.record(s["customer_id"]), app.matches(s["customer_id"], s["account_number"], s["routing"]))
        bad = P.status_for(app.record(s["customer_id"]), app.matches(s["customer_id"], "998877665544", s["routing"]))
        print("app user, correct account   ->", good["status"])
        print("app user, changed account   ->", bad["status"])
        print("what the database stores (no key):")
        print(json.dumps(app.raw()[:1], indent=2, default=str))
    except Exception as e:  # noqa: BLE001
        print(f"app user check FAILED: {type(e).__name__}: {str(e)[:300]}")
        print("If it says 'not allowed to do action [find]': add moneyverse.payees (find) and "
              "encryption.__keyVault (find) to the moneyverse_app role.")
        return 2
    return 0 if (good["status"] == "verified" and bad["status"] == "mismatch") else 2


if __name__ == "__main__":
    sys.exit(main())
