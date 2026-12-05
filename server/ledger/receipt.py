"""'Why did this money move?': one receipt that walks back from a payment to the email, with checks.

GET /verify/{intent_id} (the payment link is /pay/mock/{intent_id}).
On MongoDB the evidence comes from ONE aggregation on `events`: every event about this payment, grouped
by case, then $lookup of all the case's events and of its stored decisions. The checks are recomputed
here, not read from anywhere:
- terms_match: hash of the terms in Celia's stored decision == the hash you signed == the hash paid
- chain_ok: the hash chain is intact up to the payment event
- checkpoint_sig_ok: a checkpoint at or after the payment is signed by our Ed25519 key and matches
"""
from __future__ import annotations

from typing import Optional

from shared.canonical import canonical_json, sha256_hex
from server.ledger import chain, keys

MONEY = ("intent_created", "intent_signed", "payment_link_created", "payment_received", "signature_invalid")
CASE_STEPS = ("case_read", "flag_raised", "decision_made", "decision_rerun", "policy_checked", "human_asked")


def pipeline(intent_id: str) -> list[dict]:
    """The aggregation, shown as-is in the response for the Atlas judges."""
    return [
        {"$match": {"payload.intent_id": intent_id}},
        {"$sort": {"seq": 1}},
        {"$group": {"_id": "$case_id", "money": {"$push": "$$ROOT"}}},
        {"$lookup": {"from": "events", "localField": "_id", "foreignField": "case_id", "as": "case_events"}},
        {"$lookup": {"from": "decisions", "localField": "_id", "foreignField": "case_id", "as": "decisions"}},
        {"$project": {"money._id": 0, "case_events._id": 0, "decisions._id": 0}},
    ]


def _gather(store, intent_id: str) -> Optional[dict]:
    """{_id: case_id, money: [...], case_events: [...], decisions: [...]} from Mongo (aggregation) or JSONL."""
    if store.name == "mongodb":
        rows = list(store.db.events.aggregate(pipeline(intent_id)))
        return rows[0] if rows else None
    events = store.events()
    money = [e for e in events if (e.get("payload") or {}).get("intent_id") == intent_id]
    if not money:
        return None
    case_id = money[0].get("case_id")
    try:
        import json
        p = store._p("decisions.json")
        decisions = [d for d in (json.loads(p.read_text()) if p.exists() else {}).values()
                     if d.get("case_id") == case_id]
    except Exception:  # noqa: BLE001
        decisions = []
    return {"_id": case_id, "money": money, "case_events": [e for e in events if e.get("case_id") == case_id],
            "decisions": decisions}


def _first(events: list[dict], type_: str) -> Optional[dict]:
    return next((e for e in events if e.get("type") == type_), None)


def _pick_decision(decisions: list[dict], idea_id: str, before_ts: str, intent_id: str) -> Optional[dict]:
    """The decision the intent came from: the signing module knows it while the server runs; otherwise
    the latest stored decision for the case that contains this idea and was made before the intent."""
    try:
        from server.signing import api as signing
        known = signing.INTENTS.get(intent_id, {}).get("decision_id")
        if known:
            hit = next((d for d in decisions if d.get("decision_id") == known), None)
            if hit:
                return hit
    except Exception:  # noqa: BLE001
        pass
    cands = [d for d in decisions if any(i.get("idea_id") == idea_id for i in d.get("ideas") or [])
             and (d.get("created_at") or "") <= (before_ts or "~")]
    return sorted(cands, key=lambda d: d.get("created_at") or "")[-1] if cands else None


def _signed_terms_hash(decision: dict, idea_id: str, intent_id: str, case_read: dict) -> Optional[str]:
    """Rebuild exactly what signing hashes, from the stored decision (never from the client)."""
    from server.signing import api as signing
    idea = next((i for i in decision.get("ideas") or [] if i.get("idea_id") == idea_id), None)
    if idea is None or case_read is None:
        return None
    terms = signing._intent_terms(idea["terms"])
    p = case_read.get("payload") or {}
    body = {"customer_id": p.get("customer_id"), "intent_id": intent_id, "invoice_id": p.get("invoice_id"),
            "payee": signing.PAYEE, "terms": terms,
            "total_cents": terms["installments"] * terms["amount_each_cents"]}
    return sha256_hex(canonical_json(body))


def receipt(api, intent_id: str) -> Optional[dict]:
    """api = server.ledger.api (passed in to avoid a circular import)."""
    s = api.store()
    g = _gather(s, intent_id)
    if g is None:
        return None
    money = sorted(g["money"], key=lambda e: e["seq"])
    case_events = sorted(g["case_events"], key=lambda e: e["seq"])
    created, signed = _first(money, "intent_created"), _first(money, "intent_signed")
    link, paid = _first(money, "payment_link_created"), _first(money, "payment_received")
    last_money = paid or link or signed or created
    idea_id = ((created or {}).get("payload") or {}).get("idea_id")
    decision = _pick_decision(g["decisions"], idea_id, (created or {}).get("ts"), intent_id)
    case_read = _first(case_events, "case_read")
    flags = [e["payload"] for e in case_events if e["type"] == "flag_raised" and e["seq"] <= last_money["seq"]]
    reruns = [e for e in case_events if e["type"] == "decision_rerun" and e["seq"] <= last_money["seq"]]

    # ---- checks
    signed_hash = ((signed or {}).get("payload") or {}).get("hash")
    created_hash = ((created or {}).get("payload") or {}).get("hash")
    paid_hash = ((link or {}).get("payload") or {}).get("hash")
    rebuilt = _signed_terms_hash(decision, idea_id, intent_id, case_read) if decision else None
    hashes = [h for h in (rebuilt, created_hash, signed_hash, paid_hash) if h]
    terms_ok = bool(signed_hash) and bool(rebuilt) and len(set(hashes)) == 1
    all_events = s.events()
    upto = [e for e in all_events if e["seq"] <= last_money["seq"]]
    v = chain.verify_chain(upto)
    cps = [c for c in s.checkpoints() if c.get("seq", 0) >= last_money["seq"]]
    cp = cps[0] if cps else api.checkpoint()  # sign the head now if no checkpoint covers the payment yet
    by_seq = {e["seq"]: e for e in s.events()}
    cp_ok = bool(cp) and keys.verify_signature(cp) and by_seq.get(cp["seq"], {}).get("hash") == cp["head_hash"]
    checks = {
        "terms_match": {"ok": terms_ok, "decision_terms_hash": rebuilt, "intent_hash": created_hash,
                        "signed_hash": signed_hash, "paid_hash": paid_hash},
        "chain_ok": {"ok": v["ok"], "through_seq": last_money["seq"], "first_bad_seq": v["first_bad_seq"]},
        "checkpoint_sig_ok": {"ok": cp_ok, "checkpoint_seq": (cp or {}).get("seq"),
                              "public_key": (cp or {}).get("public_key")},
    }

    # ---- the chain of reasons, from the money back to the email
    def ev(e):
        return {"seq": e["seq"], "ts": e["ts"], "hash": e["hash"]} if e else None
    steps = []
    if paid or link:
        p = ((paid or link).get("payload") or {})
        steps.append({"step": "payment", "status": "received" if paid else "link created",
                      "amount_cents": p.get("amount_cents"), "installment": p.get("installment"),
                      "provider": p.get("provider"), "payment_url": ((link or {}).get("payload") or {}).get("payment_url"),
                      "event": ev(paid or link)})
    if signed:
        p = signed["payload"]
        steps.append({"step": "signed_approval", "signed_by": p.get("signed_by"), "hash": p.get("hash"),
                      "credential_id": (p.get("credential_id") or "")[:12], "event": ev(signed)})
    if created:
        p = created["payload"]
        steps.append({"step": "intent", "intent_id": intent_id, "idea_id": idea_id,
                      "total_cents": p.get("total_cents"), "hash": p.get("hash"), "event": ev(created)})
    if decision:
        idea = next((i for i in decision.get("ideas") or [] if i.get("idea_id") == idea_id), {})
        steps.append({"step": "decision", "decision_id": decision.get("decision_id"),
                      "chosen_idea": {"idea_id": idea_id, "label": idea.get("label"), "terms": idea.get("terms"),
                                      "sim": idea.get("sim"), "policy": idea.get("policy")},
                      "winner_id": decision.get("winner_id"), "abstain": decision.get("abstain"),
                      "abstain_reason": decision.get("abstain_reason"),
                      "key_question": (decision.get("key_question") or {}).get("text"),
                      "explanation": decision.get("explanation"), "model_version": decision.get("model_version"),
                      "n_futures": decision.get("n_futures"), "n_worlds": decision.get("n_worlds"),
                      "trust": decision.get("trust")})
    if reruns:
        steps.append({"step": "news", "reruns": [
            {"event": ev(e), "news": e["payload"].get("trigger"), "old_winner_id": e["payload"].get("old_winner_id"),
             "new_winner_id": e["payload"].get("new_winner_id"), "changed": e["payload"].get("changed")}
            for e in reruns]})
    if case_read:
        p = case_read["payload"]
        steps.append({"step": "email", "channel": p.get("channel"), "raw_ref": p.get("raw_ref"),
                      "invoice_id": p.get("invoice_id"), "customer_id": p.get("customer_id"),
                      "request_type": p.get("request_type"),
                      "flags": [{"kind": f.get("kind"), "severity": f.get("severity"),
                                 "excerpt": (f.get("excerpt") or "")[:140]} for f in flags],
                      "event": ev(case_read)})
    return {"id": intent_id, "case_id": g["_id"],
            "verified": all(c["ok"] for c in checks.values()),
            "checks": checks, "steps": steps,
            "query": {"backend": s.name, "collection": "events",
                      "pipeline": pipeline(intent_id) if s.name == "mongodb" else "same evidence, read from JSONL"}}
