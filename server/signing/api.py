"""signing module. Owner: Anish."""
from shared.config import mocked
from server.common import todo


def create_intent(decision_id: str, idea_id: str) -> dict:
    todo("Anish", "build terms from the Decision, canonical JSON, sha256, status pending")


def sign_options(intent_id: str) -> dict:
    todo("Anish", "WebAuthn assertion options with challenge = intent hash bytes")


def sign(intent_id: str, assertion: dict) -> dict:
    todo("Anish", "recompute hash, verify assertion, set signed/invalid, log_event")


def tamper_test(intent_id: str, field: str, new_value) -> dict:
    todo("Anish", "change one field, recompute hash, verify stored assertion -> invalid")


def register_options(user: str) -> dict:
    todo("Anish", "WebAuthn registration options")


def register_verify(attestation: dict) -> dict:
    todo("Anish", "verify registration, store credential")
