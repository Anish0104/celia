"""signing module. Owner: Anish."""
from shared.config import mocked
from server.common import todo

# In-memory intent store, keyed by intent_id. Insertion order = creation order.
# create_intent() must add each new intent here.
INTENTS: dict[str, dict] = {}


def latest_pending() -> dict | None:
    """Newest intent whose status is still pending, or None."""
    for intent in reversed(list(INTENTS.values())):
        if intent.get("status") == "pending":
            return intent
    return None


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
