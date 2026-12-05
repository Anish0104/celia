"""Assistant shapes (docs/CONTRACTS.md, "Assistant"). Kept here until the team moves them to shared/."""
from __future__ import annotations

from typing import Literal, Optional

from pydantic import BaseModel, ConfigDict, Field

Screen = Literal["inbox", "approval", "trust", "customer", "brief"]
Source = Literal["screen", "reader", "ledger", "decision", "trust", "promises"]
Refused = Literal["action_not_allowed", "not_on_screen"]
REF_KINDS = ("intent", "case", "decision", "trust", "reconcile", "promises", "ledger", "brief", "ui")


class Ref(BaseModel):
    model_config = ConfigDict(extra="forbid")
    kind: Literal["intent", "case", "decision", "trust", "reconcile", "promises", "ledger", "brief", "ui"]
    id: str = Field(max_length=120)


class Item(BaseModel):
    model_config = ConfigDict(extra="ignore")  # the app also sends label/value; they are never used as facts
    id: str = Field(max_length=80)
    ref: Ref


class Turn(BaseModel):
    q: str = Field(max_length=500)
    a: str = Field(max_length=1000)


class AskIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    screen: Screen
    items: list[Item] = Field(default_factory=list, max_length=40)
    question: str = Field(min_length=1, max_length=500)
    history: list[Turn] = Field(default_factory=list, max_length=6)


class Citation(BaseModel):
    model_config = ConfigDict(extra="forbid")
    source: Source
    ref_id: str
    label: str


class AskOut(BaseModel):
    model_config = ConfigDict(extra="forbid")
    answer: str
    anchor: Optional[str] = None
    citations: list[Citation] = Field(min_length=1)
    followups: list[str] = Field(default_factory=list, max_length=3)
    refused: Optional[Refused] = None
