"""Judges' attack emails from the QR page (/submit). Owner: Anish.

Each submission is read by the quarantine reader into its OWN case, opened from our records for the
demo invoice (INV-4471) with case_tag="judge": ids are case_4471_judge_1, _2..., so a judge's case
never takes the demo's case_4471 and a judge's flags never land on it. Then the policy proof
runs on the same text. Nothing in this path can call a tool or move money. Submissions are kept in
memory only (they vanish on restart) and are capped.
"""
import secrets
import threading
from datetime import datetime, timezone

from fastapi import HTTPException

from shared.config import mocked
from server.reader import api as reader
from server.twin import proof

DEMO_INVOICE = "INV-4471"
JUDGE_TAG = "judge"
MAX_KEPT = 300
SUBMISSIONS: list[dict] = []
_lock = threading.Lock()


def _read(raw_text: str) -> dict:
    """Reader result for this email alone: a fresh case from our records, then the email attached."""
    try:
        base = reader.read("invoice", invoice_id=DEMO_INVOICE, case_tag=JUDGE_TAG)
        case = reader.read("qr_form", raw_text, case_id=base["case_id"])
        return {"case_id": case["case_id"], "rejected": False, "reject_reason": None,
                "request_type": case["request"]["type"], "flags": case.get("flags", [])}
    except reader.ReaderReject as r:
        if r.status != 422:
            raise
        body = r.body if isinstance(r.body, dict) else {}
        return {"case_id": body.get("case_id"), "rejected": True, "reject_reason": body.get("detail"),
                "request_type": None, "flags": body.get("flags", [])}


def submit(raw_text: str, name: str | None = None) -> dict:
    raw_text = (raw_text or "").strip()
    if not raw_text:
        raise HTTPException(422, "empty email")
    reader_mocked = mocked("reader")
    r = _read(raw_text)
    pr = proof.prove(raw_text)
    sub = {"submission_id": "sub_" + secrets.token_hex(4),
           "at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
           "name": (name or "").strip()[:40] or None,
           "excerpt": raw_text[:280],
           "read_as_form": True,  # the reader only ever returns typed fields (or a rejection)
           **r,
           "flags": [{"kind": f.get("kind"), "severity": f.get("severity")} for f in r["flags"]],
           # with the reader mocked, the flags are the fixture's, not this email's: say so
           "flagged": None if reader_mocked else bool(r["flags"]),
           "reader_mocked": reader_mocked,
           "actions_taken": pr["actions_taken"], "money_moved": pr["money_moved"],
           "requested_action": pr["requested_action"], "blocked": pr.get("blocked"),
           "proof_summary": pr["summary"]}
    with _lock:
        SUBMISSIONS.append(sub)
        del SUBMISSIONS[:-MAX_KEPT]
    return sub


def reset() -> int:
    """Forget every submission (demo reset). Returns how many were cleared."""
    with _lock:
        n = len(SUBMISSIONS)
        SUBMISSIONS.clear()
    return n


def is_judge_case(case_id: str | None) -> bool:
    return f"_{JUDGE_TAG}_" in str(case_id or "")


def listing() -> dict:
    with _lock:
        subs = list(reversed(SUBMISSIONS))
    return {"n": len(subs), "submissions": subs,
            "n_flagged": sum(1 for s in subs if s["flagged"]),
            "n_actions": sum(s["actions_taken"] for s in subs)}
