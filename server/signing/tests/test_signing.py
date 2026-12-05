"""Signing engine, real code (MOCK_SIGNING=0) with a software passkey that makes genuine
WebAuthn assertions (P-256), so the py_webauthn verification itself runs."""
import base64
import hashlib
import json

import cbor2
import pytest
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.asymmetric import ec
from fastapi.testclient import TestClient

from server.main import app
from server.signing import api
from shared import contracts as C
from shared import events, fixtures

client = TestClient(app)
RP_ID, ORIGIN = "localhost", "http://localhost:3000"


def b64u(b: bytes) -> str:
    return base64.urlsafe_b64encode(b).rstrip(b"=").decode()


class SoftPasskey:
    """A minimal platform authenticator: one P-256 key, user verification always performed."""

    def __init__(self, user="judge-1"):
        self.key = ec.generate_private_key(ec.SECP256R1())
        self.cred_id = b64u(b"cred-" + user.encode())
        self.user = user
        self.count = 0

    def stored(self) -> dict:
        n = self.key.public_key().public_numbers()
        cose = cbor2.dumps({1: 2, 3: -7, -1: 1, -2: n.x.to_bytes(32, "big"), -3: n.y.to_bytes(32, "big")})
        return {"credential_id": self.cred_id, "public_key": b64u(cose), "sign_count": 0,
                "user": self.user, "created_at": "2026-12-05T00:00:00Z"}

    def assert_(self, challenge: bytes, origin=ORIGIN, rp_id=RP_ID) -> dict:
        self.count += 1
        client_data = json.dumps({"type": "webauthn.get", "challenge": b64u(challenge),
                                  "origin": origin, "crossOrigin": False}).encode()
        auth_data = hashlib.sha256(rp_id.encode()).digest() + bytes([0x05]) + self.count.to_bytes(4, "big")
        sig = self.key.sign(auth_data + hashlib.sha256(client_data).digest(), ec.ECDSA(hashes.SHA256()))
        return {"id": self.cred_id, "rawId": self.cred_id, "type": "public-key",
                "response": {"authenticatorData": b64u(auth_data), "clientDataJSON": b64u(client_data),
                             "signature": b64u(sig), "userHandle": b64u(self.user.encode())},
                "clientExtensionResults": {}}


@pytest.fixture
def logged(monkeypatch, tmp_path):
    """Real signing, fresh stores, passkeys file in tmp, events captured instead of written."""
    monkeypatch.setenv("MOCK_SIGNING", "0")
    monkeypatch.setenv("WEBAUTHN_RP_ID", RP_ID)
    monkeypatch.setenv("WEBAUTHN_ORIGIN", ORIGIN)
    monkeypatch.setattr(api, "PASSKEY_FILE", tmp_path / "passkeys.json")
    monkeypatch.setattr(api, "PASSKEYS", {})
    monkeypatch.setattr(api, "INTENTS", {})
    monkeypatch.setattr(api, "SIGNATURES", {})
    log = []
    monkeypatch.setattr(events, "log_event", lambda type, case_id, actor, payload: log.append((type, payload)))
    return log


@pytest.fixture
def passkey(logged):
    pk = SoftPasskey()
    api.PASSKEYS["judge-1"] = [pk.stored()]
    return pk


def new_intent(idea_id="idea_plan3", **extra):
    r = client.post("/intents", json={"decision_id": "dec_9a1", "idea_id": idea_id, **extra})
    assert r.status_code == 200, r.text
    return r.json()


def sign_with(pk, intent, challenge_hex=None):
    opts = client.get(f"/intents/{intent['intent_id']}/sign-options").json()
    challenge = bytes.fromhex(challenge_hex) if challenge_hex else base64.urlsafe_b64decode(opts["challenge"] + "==")
    return client.post(f"/intents/{intent['intent_id']}/sign", json=pk.assert_(challenge)).json()


# ---------- canonical hash

def test_canonical_hash_is_stable_and_matches_fixture():
    fx = fixtures.load("intent")
    fx["invoice_id"] = "INV-4471"
    assert api.canonical_of(fx) == fx["canonical"]
    assert api.hash_of(fx) == fx["hash"] == api.hash_of(json.loads(json.dumps(fx)))
    reordered = dict(reversed(list(fx.items())))
    reordered["terms"] = dict(reversed(list(fx["terms"].items())))
    assert api.hash_of(reordered) == fx["hash"]


def test_intent_hash_covers_canonical(logged):
    i = new_intent()
    C.Intent.model_validate(i)
    assert i["status"] == "pending" and i["payee"] == "account_on_file"
    assert i["hash"] == hashlib.sha256(i["canonical"].encode()).hexdigest()
    assert json.loads(i["canonical"])["intent_id"] == i["intent_id"]
    assert logged[-1][0] == "intent_created" and logged[-1][1]["hash"] == i["hash"]


# ---------- terms come from the decision

def test_terms_come_from_decision_not_client(logged):
    i = new_intent(terms={"installments": 1, "amount_each_cents": 1}, total_cents=1, payee="99-0412")
    assert i["terms"] == {"installments": 3, "amount_each_cents": 1600000, "interval_days": 30,
                          "start_date": "2027-01-01"}
    assert i["total_cents"] == 4800000 and i["payee"] == "account_on_file"


def test_discount_is_part_of_signed_terms(logged):
    i = new_intent("idea_disc10")
    assert i["terms"]["discount_pct"] == 10 and i["total_cents"] == 4320000


def test_unknown_idea_404(logged):
    assert client.post("/intents", json={"decision_id": "dec_9a1", "idea_id": "idea_nope"}).status_code == 404


def test_policy_blocked_idea_refused(logged, monkeypatch):
    monkeypatch.setenv("MOCK_POLICY", "0")
    assert client.post("/intents", json={"decision_id": "dec_9a1", "idea_id": "idea_coll"}).status_code == 422


def test_get_intent_by_id(logged):
    i = new_intent()
    assert client.get(f"/intents/{i['intent_id']}").json() == i
    assert client.get("/intents/int_missing").status_code == 404


def test_latest_returns_newest_pending(logged):
    new_intent()
    b = new_intent("idea_disc10")
    assert client.get("/intents/latest").json()["intent_id"] == b["intent_id"]


# ---------- sign

def test_sign_options_challenge_is_hash(passkey):
    i = new_intent()
    o = client.get(f"/intents/{i['intent_id']}/sign-options").json()
    assert base64.urlsafe_b64decode(o["challenge"] + "==").hex() == i["hash"]
    assert o["userVerification"] == "required" and o["rpId"] == RP_ID
    assert [c["id"] for c in o["allowCredentials"]] == [passkey.cred_id]


def test_sign_options_without_passkey_409(logged):
    assert client.get(f"/intents/{new_intent()['intent_id']}/sign-options").status_code == 409


def test_sign_ok(passkey, logged):
    s = sign_with(passkey, new_intent())
    assert s["status"] == "signed" and s["signed_by"] == "judge-1"
    assert s["credential_id"] == passkey.cred_id and s["signed_at"]
    assert logged[-1][0] == "intent_signed"


def test_sign_with_wrong_challenge_is_invalid(passkey, logged):
    i = new_intent()
    other = hashlib.sha256(b"some other terms").hexdigest()
    s = sign_with(passkey, i, challenge_hex=other)
    assert s["status"] == "invalid"
    assert logged[-1][0] == "signature_invalid"


def test_terms_changed_after_options_is_invalid(passkey):
    i = new_intent()
    opts = client.get(f"/intents/{i['intent_id']}/sign-options").json()
    api.INTENTS[i["intent_id"]]["terms"]["amount_each_cents"] = 1800000  # server-side tamper
    assertion = passkey.assert_(base64.urlsafe_b64decode(opts["challenge"] + "=="))
    assert client.post(f"/intents/{i['intent_id']}/sign", json=assertion).json()["status"] == "invalid"


def test_wrong_origin_is_invalid(passkey):
    i = new_intent()
    assertion = passkey.assert_(bytes.fromhex(i["hash"]), origin="https://evil.example")
    assert client.post(f"/intents/{i['intent_id']}/sign", json=assertion).json()["status"] == "invalid"


def test_unknown_credential_is_invalid(passkey):
    i = new_intent()
    stranger = SoftPasskey("mallory")
    assert client.post(f"/intents/{i['intent_id']}/sign",
                       json=stranger.assert_(bytes.fromhex(i["hash"]))).json()["status"] == "invalid"


def test_cannot_sign_twice(passkey):
    i = new_intent()
    sign_with(passkey, i)
    assert client.get(f"/intents/{i['intent_id']}/sign-options").status_code == 409


# ---------- tamper test

def test_tamper_test_invalidates_and_leaves_intent_alone(passkey):
    s = sign_with(passkey, new_intent())
    before = json.dumps(api.INTENTS[s["intent_id"]], sort_keys=True)
    t = client.post(f"/intents/{s['intent_id']}/tamper-test", json={}).json()
    assert t["field"] == "terms.amount_each_cents" and t["old_value"] == 1600000 and t["new_value"] == 1800000
    assert t["hash_before"] == s["hash"] and t["hash_after"] != t["hash_before"]
    assert t["valid"] is False
    assert json.dumps(api.INTENTS[s["intent_id"]], sort_keys=True) == before
    # control: the stored signature is still good for the untouched terms
    assert api.signature_valid_for(api.INTENTS[s["intent_id"]])[0] is True


def test_tamper_payee(passkey):
    s = sign_with(passkey, new_intent())
    t = client.post(f"/intents/{s['intent_id']}/tamper-test", json={"field": "payee", "new_value": "99-0412"}).json()
    assert t["valid"] is False and t["hash_after"] != t["hash_before"]


def test_tamper_unsigned_field_rejected(passkey):
    s = sign_with(passkey, new_intent())
    assert client.post(f"/intents/{s['intent_id']}/tamper-test",
                       json={"field": "status", "new_value": "paid"}).status_code == 400


# ---------- passkey registration

def test_register_options_require_uv(logged):
    o = client.post("/passkeys/register/options", json={"user": "judge-1"}).json()
    assert o["rp"]["id"] == RP_ID and o["authenticatorSelection"]["userVerification"] == "required"
    assert "judge-1" in api.REG_CHALLENGES


def test_register_verify_stores_and_persists(logged, monkeypatch):
    class V:
        credential_id, credential_public_key, sign_count = b"\x01\x02", b"\x03", 0
    seen = {}
    monkeypatch.setattr(api, "verify_registration_response", lambda **kw: seen.update(kw) or V)
    client.post("/passkeys/register/options", json={"user": "judge-1"})
    r = client.post("/passkeys/register/verify", json={"user": "judge-1", "credential": {"id": "AQI"}}).json()
    assert r == {"ok": True, "credential_id": "AQI"}
    assert seen["require_user_verification"] is True and seen["expected_origin"] == ORIGIN
    assert json.loads(api.PASSKEY_FILE.read_text())["judge-1"][0]["credential_id"] == "AQI"


def test_register_verify_without_options_400(logged):
    assert client.post("/passkeys/register/verify", json={"user": "nobody", "credential": {}}).status_code == 400


# ---------- mock mode

def test_mock_mode_returns_fixtures(monkeypatch):
    monkeypatch.setenv("MOCK_SIGNING", "1")
    assert client.post("/intents", json={"decision_id": "x", "idea_id": "y"}).json() == fixtures.load("intent")
    assert client.post("/intents/int_77c/sign", json={}).json() == fixtures.load("intent_signed")
    assert client.post("/intents/int_77c/tamper-test", json={}).json() == fixtures.load("tamper")
