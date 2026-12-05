"""The app must start, and every mock endpoint must work, without the packages only Anish's real
modules use (webauthn, cognee, google-genai). Real signing without webauthn is a clear 501."""
import os
import sys

import pytest
from fastapi.testclient import TestClient

OPTIONAL = ["webauthn", "cognee", "google.genai"]


@pytest.fixture
def fresh_app_without_optional(monkeypatch):
    for name in OPTIONAL:
        monkeypatch.setitem(sys.modules, name, None)  # `import name` now raises ImportError
    for name in [m for m in sys.modules if m.split(".")[0] in ("server", "shared")]:
        monkeypatch.delitem(sys.modules, name)  # restored after the test
    import server.main
    return TestClient(server.main.app)


def test_app_starts_and_mocks_work_without_optional_packages(fresh_app_without_optional, monkeypatch):
    client = fresh_app_without_optional
    monkeypatch.setenv("MOCK", "1")
    for k in [k for k in os.environ if k.startswith("MOCK_")]:
        monkeypatch.delenv(k)  # all mocked, whatever per-module overrides the shell has
    for name in OPTIONAL:
        assert sys.modules[name] is None  # still hidden, not imported for real by the app
    assert client.get("/health").json()["ok"]
    assert client.post("/intents", json={"decision_id": "dec_9a1", "idea_id": "idea_plan3"}).json()["status"] == "pending"
    assert client.post("/intents/int_77c/sign", json={}).json()["status"] == "signed"
    assert client.post("/twin", json={"raw_text": "hi"}).status_code == 200


def test_real_signing_without_webauthn_is_501(fresh_app_without_optional, monkeypatch):
    client = fresh_app_without_optional
    monkeypatch.setenv("MOCK_SIGNING", "0")
    r = client.post("/passkeys/register/options", json={"user": "judge-1"})
    assert r.status_code == 501 and "install webauthn" in r.json()["detail"]
    i = client.post("/intents", json={"decision_id": "dec_9a1", "idea_id": "idea_plan3"}).json()
    for resp in (client.get(f"/intents/{i['intent_id']}/sign-options"),
                 client.post(f"/intents/{i['intent_id']}/sign", json={"id": "x"})):
        assert resp.status_code == 501  # not "invalid": a missing package is not a bad signature
    assert client.get(f"/intents/{i['intent_id']}").json()["status"] == "pending"
