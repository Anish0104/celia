"""Repair the real ledger after test runs wrote to it (dry run by default):

    python -m server.ledger.repair_atlas            # shows what it would do, changes nothing
    python -m server.ledger.repair_atlas --apply    # does it, with the admin user

What it fixes, and how it proves each fix:
1. An event whose payload was overwritten: the original payload is rebuilt from the evidence around it
   (a policy_checked event from the stored decision it belongs to) and written back ONLY if it hashes
   to the event's own stored hash, so the restored payload is provably the original.
2. Test events appended at the end of the chain (case_read with payload {"i": n}, and checkpoint /
   rotation events signed with the test keys): removed only if they form the tail of the chain.
3. Checkpoints signed by a key that is neither ours nor retired: removed.
Then it verifies the chain and checkpoints with the app's keys.
"""
from __future__ import annotations

import os
import sys

from server.ledger import chain

TEST_SEEDS = ("11" * 32, "22" * 32, "33" * 32)


def _pub(seed_hex: str) -> str:
    from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
    from server.ledger.keys import public_hex
    return public_hex(Ed25519PrivateKey.from_private_bytes(bytes.fromhex(seed_hex)))


def is_test_event(e: dict, test_pubs: set) -> bool:
    p = e.get("payload") or {}
    return ((e.get("type") == "case_read" and e.get("actor") == "reader" and set(p) == {"i"})
            or (e.get("type") == "ledger_checkpoint" and p.get("public_key") in test_pubs)
            or (e.get("type") == "ledger_key_rotated" and p.get("new_public_key") in test_pubs))


def rebuild_candidates(e: dict, events: list[dict], db) -> list[dict]:
    """Possible original payloads for an overwritten event, from the surrounding evidence."""
    out = []
    if e.get("type") == "policy_checked":
        later = [x for x in events if x["seq"] > e["seq"] and x.get("case_id") == e.get("case_id")
                 and x.get("type") == "decision_made"]
        for dm in later[:1]:
            did = (dm.get("payload") or {}).get("decision_id")
            d = db["decisions"].find_one({"decision_id": did}) if did else None
            if d:
                out.append({"decision_id": did,
                            "results": {i["idea_id"]: (i.get("policy") or {}).get("allowed") for i in d["ideas"]}})
    return out


def plan(db, current_pub: str, retired: dict) -> dict:
    """What needs fixing. Pure reads."""
    test_pubs = {_pub(s) for s in TEST_SEEDS}
    events = sorted(db["events"].find({}, {"_id": 0}), key=lambda e: e["seq"])
    cps = list(db["checkpoints"].find({}, {"_id": 0}))
    junk = [e for e in events if is_test_event(e, test_pubs)]
    first_junk = min((e["seq"] for e in junk), default=None)
    tail_ok = first_junk is None or all(is_test_event(e, test_pubs) for e in events if e["seq"] >= first_junk)
    keep = [e for e in events if first_junk is None or e["seq"] < first_junk] if tail_ok else events
    fixes, unfixable = [], []
    prev = chain.GENESIS
    for e in keep:
        if e.get("prev_hash") == prev and e.get("hash") != chain.event_hash(prev, e):
            hit = next((c for c in rebuild_candidates(e, keep, db)
                        if chain.event_hash(prev, {**e, "payload": c}) == e["hash"]), None)
            (fixes if hit else unfixable).append({"seq": e["seq"], "type": e["type"], "payload": hit}
                                                 if hit else {"seq": e["seq"], "type": e["type"]})
        prev = e.get("hash")
    trusted = {current_pub, *retired}
    bad_cps = [c for c in cps if c.get("public_key") not in trusted
               or (c.get("public_key") in retired and c["seq"] > retired[c["public_key"]])
               or (first_junk is not None and tail_ok and c["seq"] >= first_junk)]
    return {"events": len(events), "payload_fixes": fixes, "unfixable": unfixable,
            "test_events_at_tail": [e["seq"] for e in junk] if tail_ok else [],
            "test_events_not_at_tail": [] if tail_ok else [e["seq"] for e in junk],
            "first_test_seq": first_junk if tail_ok else None,
            "bad_checkpoints": [c["seq"] for c in bad_cps]}


def apply(db, p: dict) -> None:
    for f in p["payload_fixes"]:
        db["events"].update_one({"seq": f["seq"]}, {"$set": {"payload": f["payload"]}})
    if p["first_test_seq"] is not None:
        db["events"].delete_many({"seq": {"$gte": p["first_test_seq"]}})
    for seq in p["bad_checkpoints"]:
        db["checkpoints"].delete_many({"seq": seq})


def main(argv: list[str]) -> int:
    from dotenv import load_dotenv
    load_dotenv()
    from pymongo import MongoClient
    from server.ledger import api, keys
    admin_uri = os.getenv("MONGODB_ADMIN_URI", "").strip()
    if not admin_uri:
        print("MONGODB_ADMIN_URI is not set")
        return 1
    db = MongoClient(admin_uri, serverSelectionTimeoutMS=8000)[os.getenv("MONGODB_DB", "moneyverse")]
    current = keys.public_hex(keys.signing_key()[0])
    p = plan(db, current, keys.retired_keys())
    print(f"events in ledger:            {p['events']}")
    print(f"overwritten payloads to fix: {[(f['seq'], f['type']) for f in p['payload_fixes']]}")
    print(f"cannot rebuild:              {p['unfixable']}")
    print(f"test events at the tail:     {p['test_events_at_tail']}")
    if p["test_events_not_at_tail"]:
        print(f"TEST EVENTS NOT AT THE TAIL (left alone): {p['test_events_not_at_tail']}")
    print(f"checkpoints to remove:       {p['bad_checkpoints']}")
    if "--apply" not in argv:
        print("dry run: nothing changed. Run again with --apply to fix.")
        return 0
    apply(db, p)
    os.environ["MONGODB_URI"] = os.getenv("MONGODB_URI", "") or admin_uri
    api.reset_store()
    v = api.verify()
    print(f"after repair: ok={v['ok']} first_bad_seq={v['first_bad_seq']} reason={v['reason']} "
          f"events={v['n_events']} checkpoints_checked={v['checkpoints_checked']}")
    return 0 if v["ok"] else 2


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
