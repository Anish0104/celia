"""Shared entry points for the ledger (implemented by Navneet in server/ledger/api.py).
Everyone imports from here so the signature never changes:

    from shared.events import log_event, insert_news
    log_event("case_read", case_id="case_4471", actor="reader", payload={...})
"""
from server.ledger.api import insert_news, log_event  # noqa: F401
