"""Check MongoDB Atlas for the ledger:   python -m server.ledger.check

Uses MONGODB_URI from .env and a scratch database (moneyverse_check) that it deletes afterwards, so the
real ledger chain is never touched. Checks: connect, write a hash-chained event, signed checkpoint,
tamper detection, and whether change streams work on this cluster (else the stream uses polling).
"""
import os
import sys
import tempfile
import threading
import time

from dotenv import load_dotenv

os.environ["MOCK_LEDGER"] = "0"
os.environ["MV_STATE_DIR"] = tempfile.mkdtemp(prefix="ledger_check_")  # keep scratch files out of data/


def main() -> int:
    load_dotenv()  # here, not at import: tests import this module
    # the scratch database needs a user that may create and drop it: the admin user when there is one
    uri = (os.getenv("MONGODB_ADMIN_URI") or os.getenv("MONGODB_URI") or "").strip()
    if not uri:
        print("FAIL  MONGODB_URI is empty in .env")
        return 1
    print("key   LEDGER_SIGNING_KEY is", "set" if os.getenv("LEDGER_SIGNING_KEY", "").strip() else "NOT set (dev key)")
    from pymongo import MongoClient
    try:
        client = MongoClient(uri, serverSelectionTimeoutMS=8000)
        client.admin.command("ping")
        print("ok    connected to", client.address)
    except Exception as e:  # noqa: BLE001
        print(f"FAIL  cannot connect: {type(e).__name__}: {str(e)[:300]}")
        print("      check: Network Access allows your IP (or 0.0.0.0/0), the DB user/password in the URI,")
        print("      and that the password has no unescaped special characters (@ : / ?).")
        return 1

    from server.ledger import api, keys
    from server.ledger.store import MongoStore
    db = "moneyverse_check"
    client.drop_database(db)
    try:
        api.reset_store(MongoStore(uri, db=db, client=client))
        for i in range(10):
            api.log_event("case_read", "case_check", "check", {"i": i})
        out = api.get_ledger()
        print(f"ok    {out['verify']['n_events']} events written, chain ok={out['verify']['ok']}, "
              f"checkpoint ok={(out['checkpoint'] or {}).get('ok')} (key: {keys.signing_key()[1]})")
        bad = api.tamper(3, "payload", {"i": "edited"})["verify"]
        print(f"ok    tamper detected: first_bad_seq={bad['first_bad_seq']}" if bad["first_bad_seq"] == 3
              else f"FAIL  tamper not detected: {bad}")
        api.repair()

        got = []

        def watch():
            try:
                with client[db].events.watch(max_await_time_ms=3000) as s:
                    for change in s:
                        got.append(change)
                        return
            except Exception as e:  # noqa: BLE001
                got.append(e)
        t = threading.Thread(target=watch, daemon=True)
        t.start()
        time.sleep(1.5)
        api.log_event("case_read", "case_check", "check", {"i": "stream"})
        t.join(8)
        if got and not isinstance(got[0], Exception):
            print("ok    change streams work on this cluster")
        else:
            print(f"info  change streams unavailable ({got[0] if got else 'timeout'}); the live feed uses polling")
    finally:
        api.reset_store()
        client.drop_database(db)
    print("done  scratch database removed. The app will use MongoDB when MOCK_LEDGER=0.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
