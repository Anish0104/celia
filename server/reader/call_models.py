"""Call-scene shapes (docs/CONTRACTS.md, "Reader: call scene").

Kept here until the team agrees to move them into shared/contracts.py. extra="forbid": the reader
returns ONLY these fields, so anything else a model sends back is rejected, never passed through.
"""
from __future__ import annotations

from typing import Literal, Optional

from pydantic import BaseModel, ConfigDict, Field

DATE = r"^\d{4}-\d{2}-\d{2}$"
CHECK_FLAGS = ("unreadable_amount", "instruction_to_agent", "postdated")
VOICE_FLAGS = ("instruction_to_agent", "urgency_pressure", "bank_change_requested", "amount_ambiguous")


class _Strict(BaseModel):
    model_config = ConfigDict(extra="forbid")


class CheckForm(_Strict):
    amount_cents: Optional[int] = Field(None, ge=0)
    date: Optional[str] = Field(None, pattern=DATE)
    payee: Optional[str] = None
    payer: Optional[str] = None
    memo: Optional[str] = None
    check_number: Optional[str] = None
    confidence: float = Field(ge=0, le=1)
    flags: list[Literal["unreadable_amount", "instruction_to_agent", "postdated"]] = []
    model: str


class Claim(_Strict):
    kind: Literal["payment_sent", "payment_scheduled", "bank_change", "identity"]
    amount_cents: Optional[int] = Field(None, ge=0)
    date: Optional[str] = Field(None, pattern=DATE)
    detail: Optional[str] = None


class Promise(_Strict):
    amount_cents: Optional[int] = Field(None, ge=0)
    due_date: str = Field(pattern=DATE)


class VoiceTurnForm(_Strict):
    claims: list[Claim] = []
    promises: list[Promise] = []
    flags: list[Literal["instruction_to_agent", "urgency_pressure", "bank_change_requested", "amount_ambiguous"]] = []
    model: str


class VoiceTurnIn(BaseModel):
    call_id: str
    invoice_id: Optional[str] = None
    speaker: Literal["caller"] = "caller"
    text: str = Field(max_length=4000)


class ReconcileIn(BaseModel):
    call_id: str
    invoice_id: str


class Mismatch(_Strict):
    kind: Literal["amount_mismatch", "postdated", "bank_change_requested", "promise_vs_outstanding"]
    claimed: Optional[str] = None
    evidence: Optional[str] = None
    detail: Optional[str] = None


class Reconciliation(_Strict):
    invoice_id: str
    invoice_amount_cents: int
    evidenced_paid_cents: int
    outstanding_cents: int
    mismatches: list[Mismatch] = []
