"""Archil sandbox for the quarantine read (step 2: visible text -> form).

Each email is read in a fresh Archil microVM (POST /api/disks/{id}/exec): it gets only the visible
text, the fixed prompt and schema, and the Gemini key. It has no tools and nothing on its disk; it calls
Gemini once and prints the form as JSON. The microVM is destroyed after the command.

Network: we ask Archil to deny all egress except the Gemini API. That policy needs a paid Archil plan;
on a plan without it, Archil answers `network_plan_required`, we run without the policy and report
`egress_restricted: false` (logged as fallback_used). Any Archil failure falls back to the locked
subprocess, then to the regex reader.

Env: ARCHIL_API_KEY (required), ARCHIL_API_HOST (default us-east-1), ARCHIL_DISK_ID (optional: found
or created by name "moneyverse-reader" otherwise). The Gemini key travels inside the exec command (the
REST API has no secret field): it is never logged, and error text is scrubbed of it.
"""
from __future__ import annotations

import base64
import json
import os
import threading
import urllib.error
import urllib.request

DEFAULT_HOST = "https://control.green.us-east-1.aws.prod.archil.com"
DISK_NAME = "moneyverse-reader"
GEMINI_HOST = "generativelanguage.googleapis.com"
MAX_COMMAND = 100 * 1024  # Archil's command limit
EGRESS = {"egress": {"default": "deny", "allow": [GEMINI_HOST]}}

_lock = threading.Lock()
_disk: str | None = None
_egress_ok: bool | None = None  # None = not tried yet; False = plan has no network policies

# Runs inside the microVM (its Python 3.10, standard library only). argv[1] = base64 JSON request.
WORKER = r'''
import base64, json, sys, urllib.request, urllib.error
req = json.loads(base64.b64decode(sys.argv[1]))
body = json.dumps({"contents": [{"parts": [{"text": req["prompt"]}]}],
                   "generationConfig": {"responseMimeType": "application/json",
                                        "responseSchema": req["schema"], "temperature": 0}}).encode()
last = "no model"
for model in req["models"]:
    r = urllib.request.Request(
        "https://generativelanguage.googleapis.com/v1beta/models/%s:generateContent" % model, data=body,
        headers={"Content-Type": "application/json", "x-goog-api-key": req["key"]})
    try:
        out = json.loads(urllib.request.urlopen(r, timeout=40).read())
        text = out["candidates"][0]["content"]["parts"][0]["text"]
        print(json.dumps({"model": model, "form": json.loads(text)}))
        sys.exit(0)
    except urllib.error.HTTPError as e:
        last = "%s: HTTP %s" % (model, e.code)
        if e.code in (404, 400):
            continue
        break
    except Exception as e:
        last = "%s: %s" % (model, type(e).__name__)
        break
sys.stderr.write(last)
sys.exit(3)
'''


class ArchilError(RuntimeError):
    pass


def configured() -> bool:
    return bool(os.getenv("ARCHIL_API_KEY")) and os.getenv("READER_SANDBOX", "archil").lower() != "subprocess"


def _host() -> str:
    return (os.getenv("ARCHIL_API_HOST") or DEFAULT_HOST).rstrip("/")


def _scrub(text: str) -> str:
    for secret in (os.getenv("GEMINI_API_KEY"), os.getenv("ARCHIL_API_KEY")):
        if secret:
            text = text.replace(secret, "***")
    return text[:300]


def _api(method: str, path: str, body: dict | None = None, timeout: float = 60.0) -> tuple[int, dict]:
    req = urllib.request.Request(
        _host() + path, method=method, data=json.dumps(body).encode() if body is not None else None,
        headers={"Authorization": f"Bearer {os.environ['ARCHIL_API_KEY']}", "Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            return r.status, json.loads(r.read() or b"{}")
    except urllib.error.HTTPError as e:
        raw = e.read() or b"{}"
        try:
            return e.code, json.loads(raw)
        except ValueError:
            return e.code, {"error": _scrub(raw.decode("utf-8", "replace"))}


def disk_id() -> str:
    """ARCHIL_DISK_ID, else the disk named moneyverse-reader (created on first use)."""
    global _disk
    if os.getenv("ARCHIL_DISK_ID"):
        return os.environ["ARCHIL_DISK_ID"]
    with _lock:
        if _disk:
            return _disk
        status, body = _api("GET", "/api/disks")
        if status == 200:
            for d in body.get("data") or []:
                if d.get("name") == DISK_NAME:
                    _disk = d.get("diskId") or d.get("id")
                    break
        if not _disk:
            status, body = _api("POST", "/api/disks", {"name": DISK_NAME})
            if status not in (200, 201):
                raise ArchilError(f"create disk: HTTP {status} {_scrub(str(body.get('error')))}")
            _disk = body["data"]["diskId"]
        return _disk


def _exec(command: str) -> tuple[dict, bool]:
    """Run one command; returns (Archil result data, egress_restricted)."""
    global _egress_ok
    path = f"/api/disks/{disk_id()}/exec"
    if _egress_ok is not False:
        status, body = _api("POST", path, {"command": command, "network": EGRESS})
        if status == 403 and body.get("code") == "network_plan_required":
            _egress_ok = False
        else:
            if status != 200 or not body.get("success"):
                raise ArchilError(f"exec: HTTP {status} {body.get('code')} {_scrub(str(body.get('error')))}")
            _egress_ok = True
            return body["data"], True
    status, body = _api("POST", path, {"command": command})
    if status != 200 or not body.get("success"):
        raise ArchilError(f"exec: HTTP {status} {body.get('code')} {_scrub(str(body.get('error')))}")
    return body["data"], False


def extract(prompt: str, schema: dict, models: list[str]) -> tuple[dict, dict]:
    """Fill the form in an Archil microVM. Returns (raw form, info{model, egress_restricted, ms, disk})."""
    payload = base64.b64encode(json.dumps({"prompt": prompt, "schema": schema, "models": models,
                                           "key": os.environ["GEMINI_API_KEY"]}).encode()).decode()
    script = base64.b64encode(WORKER.encode()).decode()
    command = (f'python3 -c "import base64,sys; exec(base64.b64decode(\'{script}\'))" {payload}')
    if len(command) > MAX_COMMAND:
        raise ArchilError("email too long for one Archil command")
    data, restricted = _exec(command)
    if data.get("exitCode") != 0:
        raise ArchilError(f"worker exited {data.get('exitCode')}: {_scrub(data.get('stderr') or '')}")
    out = json.loads((data.get("stdout") or "").strip().splitlines()[-1])
    return out["form"], {"model": out["model"], "egress_restricted": restricted,
                         "ms": (data.get("timing") or {}).get("totalMs"), "disk": disk_id()}
