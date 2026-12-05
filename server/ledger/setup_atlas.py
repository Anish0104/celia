"""One-time Atlas setup for the append-only ledger, then a live check.

    python -m server.ledger.setup_atlas

1. With MONGODB_ADMIN_URI: add $jsonSchema validators to `events` and `checkpoints`, create indexes.
2. With MONGODB_URI (the app user with the moneyverse_app role): try to edit, delete and forge
   history. Every attempt should be refused by MongoDB.
The custom role itself is created in the Atlas UI (Database & Network Access -> Custom Roles);
server/ledger/guards.py APP_ROLE lists its privileges.
"""
import json
import os
import sys

from dotenv import load_dotenv



def main() -> int:
    load_dotenv()  # here, not at import: tests import this module
    from pymongo import MongoClient
    from server.ledger import guards as G
    admin_uri, app_uri = os.getenv("MONGODB_ADMIN_URI", "").strip(), os.getenv("MONGODB_URI", "").strip()
    if not admin_uri or not app_uri:
        print("Set both MONGODB_ADMIN_URI (admin user) and MONGODB_URI (moneyverse_app user) in .env")
        return 1
    if admin_uri == app_uri:
        print("MONGODB_URI is the same as MONGODB_ADMIN_URI: put the moneyverse_app user's URI in MONGODB_URI")
        return 1
    name = os.getenv("MONGODB_DB", "moneyverse")
    admin = MongoClient(admin_uri, serverSelectionTimeoutMS=8000)[name]
    app = MongoClient(app_uri, serverSelectionTimeoutMS=8000)[name]
    print("setup:", G.setup(admin))
    result = G.probe(app, admin)
    print(json.dumps(result, indent=2))
    print("ALL REFUSED: history is append-only for the app." if result["all_refused"]
          else "Some writes were ALLOWED: check the moneyverse_app role in Atlas.")
    return 0 if result["all_refused"] else 2


if __name__ == "__main__":
    sys.exit(main())
