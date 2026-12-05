"""Archil sandbox for the quarantine read. No live calls: the Archil HTTP API is faked."""
import json

import pytest

from server.reader import archil
from server.reader import extract as X

FORM = {"invoice_ref": "INV-4471", "request": {"type": "more_time", "summary": "Asks for more time to pay"},
        "suspicious_spans": []}
EMAIL = "Hi, cash is tight. Can we have more time on INV-4471?"


@pytest.fixture(autouse=True)
def env(monkeypatch):
    monkeypatch.setenv("ARCHIL_API_KEY", "key-test-archil")
    monkeypatch.setenv("GEMINI_API_KEY", "gem-test-secret")
    monkeypatch.setenv("READER_LLM", "1")
    monkeypatch.delenv("READER_SANDBOX", raising=False)
    monkeypatch.delenv("ARCHIL_DISK_ID", raising=False)
    monkeypatch.setattr(X, "_live_blocked", lambda: None)
    monkeypatch.setattr(X, "_locked_subprocess", lambda v: pytest.fail("subprocess should not run"))
    monkeypatch.setattr(archil, "_disk", None)
    monkeypatch.setattr(archil, "_egress_ok", None)


def fake_api(calls, plan_has_network=False, exit_code=0):
    def api(method, path, body=None, timeout=60.0):
        calls.append((method, path, body))
        if method == "GET" and path == "/api/disks":
            return 200, {"success": True, "data": [{"diskId": "dsk-0000000000000001", "name": "moneyverse-reader"}]}
        if path.endswith("/exec"):
            if "network" in body and not plan_has_network:
                return 403, {"success": False, "code": "network_plan_required", "error": "needs a paid plan"}
            out = json.dumps({"model": "gemini-flash-lite-latest", "form": FORM})
            return 200, {"success": True, "data": {"exitCode": exit_code, "stdout": out + "\n",
                                                   "stderr": "boom gem-test-secret" if exit_code else "",
                                                   "timing": {"totalMs": 900}}}
        return 404, {"success": False}
    return api


def test_reads_in_archil_and_reports_unrestricted_egress(monkeypatch):
    calls = []
    monkeypatch.setattr(archil, "_api", fake_api(calls))
    form, fallbacks = X.extract(EMAIL)
    assert form["_extractor"] == "gemini"
    assert form["_sandbox"] == {"name": "archil", "model": "gemini-flash-lite-latest", "egress_restricted": False,
                                "ms": 900, "disk": "dsk-0000000000000001"}
    assert form["request"]["type"] == "more_time"
    assert [f["component"] for f in fallbacks] == ["reader.sandbox.network"]
    # the plan check happens once; the next read goes straight to exec without the policy
    X.extract(EMAIL)
    execs = [c for c in calls if c[1].endswith("/exec")]
    assert ["network" in c[2] for c in execs] == [True, False, False]


def test_egress_policy_used_when_the_plan_allows_it(monkeypatch):
    calls = []
    monkeypatch.setattr(archil, "_api", fake_api(calls, plan_has_network=True))
    form, fallbacks = X.extract(EMAIL)
    assert form["_sandbox"]["egress_restricted"] is True and fallbacks == []
    body = [c for c in calls if c[1].endswith("/exec")][0][2]
    assert body["network"] == {"egress": {"default": "deny", "allow": ["generativelanguage.googleapis.com"]}}


def test_archil_failure_falls_back_to_locked_subprocess(monkeypatch):
    monkeypatch.setattr(archil, "_api", fake_api([], exit_code=3))
    monkeypatch.setattr(X, "_locked_subprocess", lambda v: FORM)
    form, fallbacks = X.extract(EMAIL)
    assert form["_sandbox"] == {"name": "locked_subprocess"}
    fb = [f for f in fallbacks if f["component"] == "reader.sandbox"][0]
    assert fb["used"] == "locked_subprocess" and "archil failed" in fb["reason"]
    assert "gem-test-secret" not in json.dumps(fallbacks)  # the key never leaks into logs


def test_not_configured_uses_subprocess(monkeypatch):
    monkeypatch.setenv("READER_SANDBOX", "subprocess")
    monkeypatch.setattr(archil, "_api", lambda *a, **k: pytest.fail("archil should not be called"))
    monkeypatch.setattr(X, "_locked_subprocess", lambda v: FORM)
    form, fallbacks = X.extract(EMAIL)
    assert form["_sandbox"] == {"name": "locked_subprocess"}
    assert "Archil not configured" in fallbacks[0]["reason"]


def test_no_archil_call_under_pytest_by_default(monkeypatch):
    monkeypatch.undo()
    monkeypatch.setenv("ARCHIL_API_KEY", "key-test-archil")
    monkeypatch.setenv("GEMINI_API_KEY", "gem-test-secret")
    monkeypatch.setenv("READER_LLM", "1")
    monkeypatch.delenv("READER_LIVE_IN_TESTS", raising=False)
    monkeypatch.setattr(archil, "_api", lambda *a, **k: pytest.fail("archil should not be called"))
    form, _ = X.extract(EMAIL)
    assert "_extractor" not in form or form["_extractor"] != "gemini"


def test_disk_created_when_missing(monkeypatch):
    calls = []

    def api(method, path, body=None, timeout=60.0):
        calls.append((method, path))
        if method == "GET":
            return 200, {"success": True, "data": []}
        return 201, {"success": True, "data": {"diskId": "dsk-00000000000000ff"}}
    monkeypatch.setattr(archil, "_api", api)
    assert archil.disk_id() == "dsk-00000000000000ff"
    assert archil.disk_id() == "dsk-00000000000000ff" and len(calls) == 2  # cached


def test_worker_script_is_valid_python():
    compile(archil.WORKER, "worker", "exec")
