"""signing module. Owner: Anish.

Passkeys (WebAuthn) + Intents. The AI never holds a key: an Intent is only "signed" when a human's
passkey signs the SHA-256 of its canonical terms, and the server re-derives that hash from the
stored terms every time it verifies.

State is in memory (INTENTS, SIGNATURES); passkeys are also persisted to data/passkeys.json.
"""
import base64
import copy
import json
import os
import secrets
from datetime import datetime, timezone
from pathlib import Path

from fastapi import HTTPException

from shared import events, fixtures
from shared.canonical import canonical_json, sha256_hex
from shared.config import mocked
from server.decision import api as decision_api
from server.policy import api as policy_api
from server.reader import api as reader_api

PAYEE = "account_on_file"
RP_NAME = "Moneyverse"
# DATA_DIR (set on Railway) else the repo's data/
PASSKEY_FILE = Path(os.getenv("DATA_DIR") or Path(__file__).resolve().parents[2] / "data") / "passkeys.json"

# In-memory intent store, keyed by intent_id. Insertion order = creation order.
INTENTS: dict[str, dict] = {}
# intent_id -> {"assertion": <the browser's assertion JSON>, "credential_id": str, "hash": signed hash}
SIGNATURES: dict[str, dict] = {}
# user handle -> list of {"credential_id", "public_key", "sign_count", "user", "created_at"}
PASSKEYS: dict[str, list[dict]] | None = None  # loaded lazily from PASSKEY_FILE
# user handle -> registration challenge bytes (one in flight per user)
REG_CHALLENGES: dict[str, bytes] = {}


def _webauthn():
    """py_webauthn, imported lazily so the app (and every mock endpoint) starts without it.
    Call this BEFORE any try/except around verification, so a missing package is a 501, not
    an "invalid" signature."""
    try:
        import webauthn
        from webauthn.helpers import structs
    except ImportError:
        raise HTTPException(501, "signing needs the webauthn package: install webauthn "
                                 "(pip install -r requirements.txt), or set MOCK_SIGNING=1")
    return webauthn, structs


def bytes_to_base64url(b: bytes) -> str:
    return base64.urlsafe_b64encode(b).rstrip(b"=").decode()


def base64url_to_bytes(s: str) -> bytes:
    return base64.urlsafe_b64decode(s + "=" * (-len(s) % 4))


def _now() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def _rp_id() -> str:
    return os.getenv("WEBAUTHN_RP_ID", "localhost")


def _origin() -> str | list[str]:
    origins = [o.strip().rstrip("/") for o in os.getenv("WEBAUTHN_ORIGIN", "http://localhost:3000").split(",")
               if o.strip()]
    return origins[0] if len(origins) == 1 else origins


# ---------- passkey store

def _passkeys() -> dict[str, list[dict]]:
    global PASSKEYS
    if PASSKEYS is None:
        PASSKEYS = json.loads(PASSKEY_FILE.read_text()) if PASSKEY_FILE.exists() else {}
    return PASSKEYS


def _save_passkeys() -> None:
    PASSKEY_FILE.parent.mkdir(parents=True, exist_ok=True)
    PASSKEY_FILE.write_text(json.dumps(_passkeys(), indent=2))


def _find_credential(credential_id: str) -> dict | None:
    for creds in _passkeys().values():
        for c in creds:
            if c["credential_id"] == credential_id:
                return c
    return None


def register_options(user: str) -> dict:
    wa, st = _webauthn()
    existing = [st.PublicKeyCredentialDescriptor(id=base64url_to_bytes(c["credential_id"]))
                for c in _passkeys().get(user, [])]
    opts = wa.generate_registration_options(
        rp_id=_rp_id(), rp_name=RP_NAME, user_name=user, user_id=user.encode(), user_display_name=user,
        authenticator_selection=st.AuthenticatorSelectionCriteria(
            resident_key=st.ResidentKeyRequirement.PREFERRED,
            user_verification=st.UserVerificationRequirement.REQUIRED),
        exclude_credentials=existing)
    REG_CHALLENGES[user] = opts.challenge
    return json.loads(wa.options_to_json(opts))


def register_verify(body: dict) -> dict:
    """body = {"user": "judge-1", "credential": <startRegistration() result>}."""
    wa, _ = _webauthn()
    user = body.get("user") or "judge-1"
    credential = body.get("credential") or body
    challenge = REG_CHALLENGES.pop(user, None)
    if challenge is None:
        raise HTTPException(400, f"no registration in progress for {user}; call /passkeys/register/options first")
    try:
        v = wa.verify_registration_response(credential=credential, expected_challenge=challenge,
                                         expected_rp_id=_rp_id(), expected_origin=_origin(),
                                         require_user_verification=True)
    except Exception as e:
        raise HTTPException(400, f"passkey registration failed: {e}")
    cred = {"credential_id": bytes_to_base64url(v.credential_id),
            "public_key": bytes_to_base64url(v.credential_public_key),
            "sign_count": v.sign_count, "user": user, "created_at": _now()}
    _passkeys().setdefault(user, []).append(cred)
    _save_passkeys()
    return {"ok": True, "credential_id": cred["credential_id"]}


# ---------- intents

def load_decision(decision_id: str) -> dict:
    """The stored Decision. Uses decision.api.get_decision() once Navneet adds it; while the
    decision module is mocked, the fixture decisions are the store."""
    getter = getattr(decision_api, "get_decision", None)
    if getter is not None and not mocked("decision"):
        d = getter(decision_id)
        if d:
            return d
    elif mocked("decision"):
        for name in ("decision", "decision_abstain"):
            d = fixtures.load(name)
            if d["decision_id"] == decision_id:
                return d
    else:
        raise HTTPException(501, "decision.api.get_decision(decision_id) is not available yet")
    raise HTTPException(404, f"decision {decision_id} not found")


def _intent_terms(idea_terms: dict) -> dict:
    """The terms a human signs. discount_pct is included only when it is not zero."""
    t = {k: idea_terms[k] for k in ("installments", "amount_each_cents", "interval_days", "start_date")}
    if idea_terms.get("discount_pct"):
        t["discount_pct"] = idea_terms["discount_pct"]
    return t


def canonical_of(intent: dict) -> str:
    """Canonical JSON of exactly the signed fields, from what is stored."""
    return canonical_json({k: intent[k] for k in
                           ("customer_id", "intent_id", "invoice_id", "payee", "terms", "total_cents")})


def hash_of(intent: dict) -> str:
    return sha256_hex(canonical_of(intent))


def create_intent(decision_id: str, idea_id: str) -> dict:
    """Terms come ONLY from the stored Decision's idea; the client sends ids, never numbers."""
    decision = load_decision(decision_id)
    idea = next((i for i in decision.get("ideas", []) if i["idea_id"] == idea_id), None)
    if idea is None:
        raise HTTPException(404, f"idea {idea_id} is not in decision {decision_id}")
    case = reader_api.get_case(decision["case_id"])
    policy = policy_api.check(idea, case)
    if not policy["allowed"]:
        raise HTTPException(422, {"message": "idea blocked by policy", "policy": policy})

    terms = _intent_terms(idea["terms"])
    intent = {
        "intent_id": f"int_{secrets.token_hex(4)}",
        "case_id": decision["case_id"], "decision_id": decision_id, "idea_id": idea_id,
        "customer_id": case["customer"]["id"], "invoice_id": case["invoice"]["id"],
        "payee": PAYEE, "terms": terms,
        "total_cents": terms["installments"] * terms["amount_each_cents"],
        "status": "pending", "signed_by": None, "signed_at": None, "credential_id": None,
    }
    intent["canonical"] = canonical_of(intent)
    intent["hash"] = sha256_hex(intent["canonical"])
    INTENTS[intent["intent_id"]] = intent
    events.log_event("intent_created", intent["case_id"], "signing",
                     {"intent_id": intent["intent_id"], "idea_id": idea_id,
                      "total_cents": intent["total_cents"], "hash": intent["hash"]})
    return intent


def _get_intent(intent_id: str) -> dict:
    intent = INTENTS.get(intent_id)
    if intent is None:
        raise HTTPException(404, f"intent {intent_id} not found")
    return intent


def get_intent(intent_id: str) -> dict:
    return _get_intent(intent_id)


def latest_pending() -> dict | None:
    """Newest intent whose status is still pending, or None."""
    for intent in reversed(list(INTENTS.values())):
        if intent.get("status") == "pending":
            return intent
    return None


# ---------- signing

def sign_options(intent_id: str) -> dict:
    wa, st = _webauthn()
    intent = _get_intent(intent_id)
    if intent["status"] != "pending":
        raise HTTPException(409, f"intent {intent_id} is {intent['status']}, not pending")
    creds = [c for cs in _passkeys().values() for c in cs]
    if not creds:
        raise HTTPException(409, "no passkey registered; open /register first")
    opts = wa.generate_authentication_options(
        rp_id=_rp_id(), challenge=bytes.fromhex(hash_of(intent)),
        allow_credentials=[st.PublicKeyCredentialDescriptor(id=base64url_to_bytes(c["credential_id"])) for c in creds],
        user_verification=st.UserVerificationRequirement.REQUIRED)
    return json.loads(wa.options_to_json(opts))


def _verify(assertion: dict, expected_hash: str, cred: dict, sign_count: int):
    wa, _ = _webauthn()
    return wa.verify_authentication_response(
        credential=assertion, expected_challenge=bytes.fromhex(expected_hash),
        expected_rp_id=_rp_id(), expected_origin=_origin(),
        credential_public_key=base64url_to_bytes(cred["public_key"]),
        credential_current_sign_count=sign_count, require_user_verification=True)


def _invalid(intent: dict, reason: str) -> dict:
    intent["status"] = "invalid"
    events.log_event("signature_invalid", intent["case_id"], "human",
                     {"intent_id": intent["intent_id"], "reason": reason})
    return intent


def sign(intent_id: str, assertion: dict) -> dict:
    """Recompute the hash from the stored terms and verify the passkey assertion against it."""
    _webauthn()  # 501 if missing, before the try below could turn it into "invalid"
    intent = _get_intent(intent_id)
    if intent["status"] != "pending":
        raise HTTPException(409, f"intent {intent_id} is {intent['status']}, not pending")
    cred = _find_credential(assertion.get("id") or assertion.get("rawId") or "")
    if cred is None:
        return _invalid(intent, "unknown credential")
    expected = hash_of(intent)  # recomputed, never taken from the stored "hash" field
    try:
        v = _verify(assertion, expected, cred, cred["sign_count"])
    except Exception as e:
        return _invalid(intent, f"assertion did not verify: {e}")

    cred["sign_count"] = v.new_sign_count
    _save_passkeys()
    SIGNATURES[intent_id] = {"assertion": assertion, "credential_id": cred["credential_id"], "hash": expected}
    intent.update(status="signed", signed_by=cred["user"], signed_at=_now(), credential_id=cred["credential_id"])
    events.log_event("intent_signed", intent["case_id"], "human",
                     {"intent_id": intent_id, "hash": expected, "signed_by": cred["user"],
                      "credential_id": cred["credential_id"]})
    return intent


def signed_hash(intent_id: str) -> str | None:
    """The hash the human's passkey actually signed (the verified challenge), or None."""
    sig = SIGNATURES.get(intent_id)
    return sig["hash"] if sig else None


# ---------- tamper test

def _set_path(obj: dict, path: str, value):
    keys = path.split(".")
    for k in keys[:-1]:
        obj = obj[k]
    old = obj.get(keys[-1])
    obj[keys[-1]] = value
    return old


def signature_valid_for(intent: dict) -> tuple[bool, str]:
    """Re-verify the stored assertion against the hash of `intent` as it stands now."""
    _webauthn()  # 501 if missing, before the try below could turn it into "not valid"
    sig = SIGNATURES.get(intent["intent_id"])
    if sig is None:
        return False, "intent has no stored signature"
    cred = _find_credential(sig["credential_id"])
    if cred is None:
        return False, "signing credential no longer registered"
    try:
        # counter 0: we are re-checking an old assertion, only the challenge/signature matter here
        _verify(sig["assertion"], hash_of(intent), cred, 0)
        return True, "signature matches these terms"
    except Exception as e:
        return False, str(e)


SIGNED_FIELDS = ("customer_id", "invoice_id", "payee", "terms", "total_cents")


def tamper_test(intent_id: str, field: str, new_value) -> dict:
    """Change one field on a COPY, recompute the hash, and check the stored signature against it."""
    intent = _get_intent(intent_id)
    if field.split(".")[0] not in SIGNED_FIELDS:
        raise HTTPException(400, f"field must be one of the signed fields: {', '.join(SIGNED_FIELDS)}")
    tampered = copy.deepcopy(intent)
    try:
        old_value = _set_path(tampered, field, new_value)
    except (KeyError, TypeError, AttributeError):
        raise HTTPException(400, f"no such field: {field}")
    valid, reason = signature_valid_for(tampered)
    return {"field": field, "old_value": old_value, "new_value": new_value,
            "hash_before": hash_of(intent), "hash_after": hash_of(tampered),
            "valid": valid, "reason": reason}
