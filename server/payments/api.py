"""payments module. Owner: Anish."""
from server.common import todo


def pay(intent_id: str) -> dict:
    todo("Anish", "refuse unless signed; re-verify hash; Swipelux sandbox or mock link")


def settle_mock(intent_id: str) -> dict:
    todo("Anish", "log payment_received, then POST outcome (source=demo)")
