"""Quarantine Reader. Owner: Juvana.

POST /cases {channel, raw_text}               email / qr_form -> Case
POST /cases {channel:"invoice", invoice_id}   overdue invoice from our records -> Case (no email)
POST /cases {channel, raw_text, case_id}      attach an email to an existing case

Pipeline for an email:
  1 split visible vs hidden text (hidden.py), before any model sees it
  2 extract a fixed form from the VISIBLE text only (extract.py)
  3 flags = rules over hidden spans + visible text + model spans (flags.py)
  4 look up customer + invoice in OUR records by invoice_ref (records.py); unknown -> reject
  5 context.enrich(case), then ledger: case_read + one flag_raised per flag
Amounts, accounts and payees never come from the email.
"""
from __future__ import annotations

import copy
import re
import threading

from fastapi import HTTPException

from shared import fixtures
from shared.config import mocked
from server.reader import extract as X
from server.reader import hidden as H
from server.reader import records
from server.reader.flags import build_flags
from server.reader.util import fallback, log, new_id, now_iso, read_json, state_dir, write_json

ACTOR = "reader"
CASES_FILE = "cases.json"
_lock = threading.Lock()


class ReaderReject(HTTPException):
    """The case is rejected (HTTP 422) or not found (404). `body` is Case-shaped where it can be.
    It is an HTTPException, so a teammate's route that calls get_case() returns a clean 4xx too."""

    def __init__(self, body: dict, status: int = 422):
        super().__init__(status_code=status, detail=body)
        self.body, self.status = body, status


# ---------- storage
def _load_all() -> dict:
    return read_json(CASES_FILE, {}) or {}


def _save(case: dict) -> None:
    with _lock:
        cases = _load_all()
        cases[case["case_id"]] = case
        write_json(CASES_FILE, cases)


def _store_raw(raw_ref: str, raw_text: str) -> None:
    d = state_dir() / "raw"
    d.mkdir(parents=True, exist_ok=True)
    (d / f"{raw_ref}.txt").write_text(raw_text)


def _case_id_for(invoice_id: str, tag: str | None = None) -> str:
    """case_<invoice digits> for the first case of an invoice; case_<digits>_2, _3... after that.
    With a tag (e.g. "judge"), always case_<digits>_<tag>_<n>, so tagged cases never take the plain id
    the demo script uses."""
    digits = re.sub(r"\D", "", invoice_id) or new_id("x")
    cases = _load_all()
    if tag:
        tag = re.sub(r"[^a-z0-9]+", "", tag.lower())[:16] or "x"
        n = 1
        while f"case_{digits}_{tag}_{n}" in cases:
            n += 1
        return f"case_{digits}_{tag}_{n}"
    base, n = f"case_{digits}", 2
    cid = base
    while cid in cases:
        cid, n = f"{base}_{n}", n + 1
    return cid


# ---------- helpers
def _enrich(case: dict) -> dict:
    try:
        from server.context import api as context
        out = context.enrich(copy.deepcopy(case))
        if isinstance(out, dict) and out.get("invoice") == case["invoice"] \
                and out.get("customer", {}).get("id") == case["customer"]["id"]:
            return out
        raise ValueError("enrich changed our record fields; ignored")
    except Exception as e:  # noqa: BLE001
        fallback(case["case_id"], ACTOR, {"component": "context.enrich",
                                          "reason": f"{e.__class__.__name__}: {str(e)[:160]}"})
        return case


def _log_case(case: dict, new_flags: list[dict], extra: dict) -> None:
    log("case_read", case["case_id"], ACTOR, {
        "channel": case["source"]["channel"], "raw_ref": case["source"]["raw_ref"],
        "invoice_id": case["invoice"]["id"], "customer_id": case["customer"]["id"],
        "request_type": case["request"]["type"], "n_flags": len(case["flags"]), **extra})
    for f in new_flags:
        log("flag_raised", case["case_id"], ACTOR, f)


def _reject(invoice_ref: str | None, reason: str, channel: str, flags: list[dict]) -> ReaderReject:
    cid = new_id("case_rejected")
    flag = {"kind": "unknown_invoice", "severity": "high",
            "excerpt": (invoice_ref or "no invoice reference found")[:120], "reason": reason}
    all_flags = [flag] + flags
    for f in all_flags:
        log("flag_raised", cid, ACTOR, {**f, "rejected": True})
    return ReaderReject({"error": "unknown_invoice", "detail": reason, "case_id": cid, "rejected": True,
                         "source": {"channel": channel}, "invoice": {"id": invoice_ref}, "flags": all_flags})


def _merge_flags(old: list[dict], new: list[dict]) -> list[dict]:
    seen = {(f["kind"], f["excerpt"]) for f in old}
    return old + [f for f in new if (f["kind"], f["excerpt"]) not in seen]


# ---------- the quarantined read
def quarantine_read(raw_text: str) -> dict:
    """Pure read: raw text -> {form, flags, hidden, extractor, fallbacks}. No lookup, no side effects."""
    visible, hidden = H.split(raw_text)
    form, fallbacks = X.extract(visible)
    extractor = form.pop("_extractor", "regex")
    sandbox = form.pop("_sandbox", None)
    flags = build_flags(visible, hidden, form["suspicious_spans"])
    return {"form": form, "flags": flags, "hidden": hidden, "extractor": extractor, "sandbox": sandbox,
            "fallbacks": fallbacks}


def _from_invoice(invoice_id: str | None, case_tag: str | None = None) -> dict:
    ref = X.normalize_invoice_ref(invoice_id)
    rec = records.lookup(ref)
    if rec is None:
        raise _reject(invoice_id, "invoice not found in our records", "invoice", [])
    cid = _case_id_for(ref, case_tag)
    case = {"case_id": cid, "received_at": now_iso(),
            "source": {"channel": "invoice", "raw_ref": f"inv_{ref.split('-', 1)[-1]}"},
            "customer": rec["customer"], "invoice": rec["invoice"],
            "request": {"type": "other", "summary": "Overdue invoice opened from our records; no message yet"},
            "flags": [], "context": {"news": [], "memory": []},
            "record_source": rec["record_source"]}
    case = _enrich(case)
    _save(case)
    _log_case(case, [], {"opened_from": "records"})
    return case


def _from_email(channel: str, raw_text: str, case_id: str | None, case_tag: str | None = None) -> dict:
    q = quarantine_read(raw_text)
    form, flags = q["form"], q["flags"]
    ref = form["invoice_ref"]

    existing = None
    if case_id:
        existing = _load_all().get(case_id)
        if existing is None:
            raise ReaderReject({"error": "case_not_found", "detail": f"no case {case_id}"}, status=404)
        if ref and ref != existing["invoice"]["id"]:
            raise _reject(ref, f"email names {ref} but case {case_id} is {existing['invoice']['id']}",
                          channel, flags)
        ref = existing["invoice"]["id"]

    rec = records.lookup(ref)
    if rec is None:
        raise _reject(ref, "invoice not found in our records" if ref else "no invoice reference in the email",
                      channel, flags)

    cid = existing["case_id"] if existing else _case_id_for(ref, case_tag)
    raw_ref = new_id("raw")
    _store_raw(raw_ref, raw_text)
    for fb in q["fallbacks"]:
        fallback(cid, ACTOR, fb)

    if existing:  # attach: request + flags update; customer, invoice and amounts stay as recorded
        case = copy.deepcopy(existing)
        case["source"] = {"channel": channel, "raw_ref": raw_ref,
                          "opened_from": existing["source"].get("opened_from", existing["source"]["channel"])}
        case["request"] = form["request"]
        case["flags"] = _merge_flags(existing["flags"], flags)
        case["updated_at"] = now_iso()
    else:
        case = {"case_id": cid, "received_at": now_iso(), "source": {"channel": channel, "raw_ref": raw_ref},
                "customer": rec["customer"], "invoice": rec["invoice"], "request": form["request"],
                "flags": flags, "context": {"news": [], "memory": []}, "record_source": rec["record_source"]}
    # the record always wins, whatever the email said
    case["customer"], case["invoice"] = rec["customer"], rec["invoice"]
    case["reader"] = {"extractor": q["extractor"], "hidden_spans": len(q["hidden"])}
    if q.get("sandbox"):
        case["reader"]["sandbox"] = q["sandbox"]

    case = _enrich(case)
    _save(case)
    new_flags = [f for f in case["flags"] if not existing or f not in existing["flags"]]
    _log_case(case, new_flags, {"attached": bool(existing), "extractor": q["extractor"],
                                "sandbox": q.get("sandbox"), "hidden_spans": len(q["hidden"])})
    return case


# ---------- public interface
def read(channel: str, raw_text: str | None = None, invoice_id: str | None = None,
         case_id: str | None = None, case_tag: str | None = None) -> dict:
    """Quarantined read -> Case. Raises ReaderReject (422) for an unknown invoice.
    case_tag (optional): name new cases case_<digits>_<tag>_<n> (e.g. "judge" for QR submissions),
    so they never take the plain case_<digits> id the demo uses."""
    if mocked("reader"):
        return fixtures.load("case")
    if channel == "invoice":
        return _from_invoice(invoice_id, case_tag)
    if not raw_text:
        raise ReaderReject({"error": "missing_raw_text", "detail": "raw_text is required for this channel"})
    return _from_email(channel, raw_text, case_id, case_tag)


def get_case(case_id: str) -> dict:
    if mocked("reader"):
        return fixtures.load("case")
    case = _load_all().get(case_id)
    if case is None:
        raise ReaderReject({"error": "case_not_found", "detail": f"no case {case_id}"}, status=404)
    return case


def find_case(case_id: str) -> dict | None:
    """For other Juvana modules: the stored case, or None. Never raises."""
    try:
        return get_case(case_id)
    except Exception:  # noqa: BLE001
        return None
