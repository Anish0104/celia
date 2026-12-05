"""Read-only fetch of authoritative data for each item ref. Nothing here writes to another module.

Every fetch goes through the owning module's own function (and its MOCK switch). A ref that cannot be
fetched is simply absent from DATA, so the assistant cannot cite it.
Customer-originated data (reader forms, call claims, promises) is marked untrusted.
"""
from __future__ import annotations

from shared import fixtures

SOURCE = {"intent": "screen", "case": "reader", "decision": "decision", "trust": "trust",
          "reconcile": "reader", "promises": "promises", "ledger": "ledger", "brief": "screen"}
UNTRUSTED = {"case", "reconcile", "promises"}
LABEL = {"intent": "Request", "case": "Case", "decision": "Recommendation", "trust": "Trust limit",
         "reconcile": "Reconcile: claims vs evidence", "promises": "Promise history", "ledger": "Ledger",
         "brief": "Night shift brief"}


def _intent(id_: str):
    from server.signing import api
    from shared.config import mocked
    if mocked("signing"):
        return fixtures.load("intent")
    it = api.get_intent(id_)
    return {k: it.get(k) for k in ("intent_id", "case_id", "customer_id", "invoice_id", "payee", "terms",
                                   "total_cents", "status", "hash", "signed_at")}


def _case(id_: str):
    from server.reader import api
    from shared.config import mocked
    c = fixtures.load("case") if mocked("reader") else api.get_case(id_)
    return {"case_id": c.get("case_id"), "customer": c.get("customer"), "invoice": c.get("invoice"),
            "request": c.get("request"), "flags": [{"kind": f.get("kind"), "severity": f.get("severity")}
                                                   for f in c.get("flags") or []]}


def _decision(id_: str):
    from server.decision import api
    from shared.config import mocked
    if mocked("decision") or id_ == "latest":
        d = api.get_decision(id_) if id_ != "latest" else None
        d = d or fixtures.load("decision")
    else:
        d = api.get_decision(id_)
    if not d:
        return None
    ideas = [{"idea_id": i.get("idea_id"), "label": i.get("label"), "terms": i.get("terms"),
              "max_regret_cents": i.get("max_regret_cents")} for i in d.get("ideas") or []]
    return {"decision_id": d.get("decision_id"), "winner_id": d.get("winner_id"), "abstain": d.get("abstain"),
            "explanation": d.get("explanation"), "key_question": d.get("key_question"), "ideas": ideas}


def _trust(_id: str):
    from server.trust import api
    t = api.current()
    return {k: t.get(k) for k in ("limit_cents", "ceiling_cents", "tier", "halvings", "lower_bound",
                                  "pending_promotion", "history") if k in t}


def _reconcile(id_: str):
    from server.reader import call
    call_id, _, invoice_id = id_.partition(":")
    return call.reconcile(call_id, invoice_id) if call_id and invoice_id else None


def _promises(id_: str):
    p = fixtures.load("promises")  # GET /customers/{id}/promises does not exist yet: illustrative fixture
    return p if p.get("customer_id") == id_ else None


def _ledger(id_: str):
    from server.ledger import api
    led = api.get_ledger(id_, limit=30)
    # event types and numbers only: payloads can hold customer text
    return {"verify": led.get("verify"), "events": [
        {"seq": e.get("seq"), "type": e.get("type"), "ts": e.get("ts"), "actor": e.get("actor")}
        for e in led.get("events") or []]}


def _brief(_id: str):
    return fixtures.load("brief")  # GET /nightshift/{run_id}/brief does not exist yet: illustrative fixture


FETCH = {"intent": _intent, "case": _case, "decision": _decision, "trust": _trust, "reconcile": _reconcile,
         "promises": _promises, "ledger": _ledger, "brief": _brief}


def _strip(obj):
    if isinstance(obj, dict):
        return {k: _strip(v) for k, v in obj.items() if not str(k).startswith("_")}
    if isinstance(obj, list):
        return [_strip(v) for v in obj]
    return obj


def fetch_all(items) -> dict[tuple[str, str], dict]:
    """{(kind, id): {"data", "source", "label", "untrusted"}} for every ref that could be fetched."""
    out: dict[tuple[str, str], dict] = {}
    for it in items:
        key = (it.ref.kind, it.ref.id)
        if key in out or it.ref.kind == "ui":
            continue
        try:
            data = FETCH[it.ref.kind](it.ref.id)
        except Exception:  # noqa: BLE001 - not found / module down: the assistant just can't see it
            data = None
        if data:
            out[key] = {"data": _strip(data), "source": SOURCE[it.ref.kind], "label": LABEL[it.ref.kind],
                        "untrusted": it.ref.kind in UNTRUSTED}
    return out
