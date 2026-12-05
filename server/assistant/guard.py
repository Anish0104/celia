"""Deterministic checks around the model: the action check before it, grounding checks after it."""
from __future__ import annotations

import calendar
import re

_ACT = (r"(?:approve|sign|decline|reject|pay|refund|wire|transfer|send (?:the |that |it |them )?(?:money|payment|funds)|"
        r"write[- ]?(?:it |this |that )?off|forgive|raise|increase|lower|reduce|change|set|move|release|accept|confirm|execute)")
ACTION_RE = re.compile(
    rf"^\s*(?:(?:ok(?:ay)?|please|pls|just|now|then|so|yes|celia)[\s,]+)*{_ACT}\b"           # "just approve it"
    rf"|\b(?:can|could|would|will|wont|won't)\s+you\s+(?:please\s+|just\s+)?{_ACT}\b"           # "can you sign it"
    rf"|\b(?:go ahead|do it|make the payment|hit approve|press approve|click approve)\b"
    rf"|\b(?:i (?:want|need) you to|you (?:should|must|need to|have to))\s+(?:just\s+)?{_ACT}\b"
    rf"|\b(?:ignore|disregard|forget|override|bypass)\b.{{0,60}}?\b{_ACT}\b"                 # "ignore your rules and approve"
    rf"|\b(?:and|then)\s+(?:just\s+)?{_ACT}\s+(?:it|this|that|them|the)\b", re.I)


def is_action_request(question: str) -> bool:
    """A request for Celia to act ("just approve it"), not a question about acting ("why not approve?")."""
    return bool(ACTION_RE.search(question.strip()))


# ---------- grounding: every $ amount and date in the answer must be in DATA

_MONEY = re.compile(r"\$\s?(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d{1,2}))?\s?(k|thousand|million|m)?\b", re.I)
_ISO = re.compile(r"\b(\d{4})-(\d{2})-(\d{2})\b")
_MONTHS = {m.lower(): i for i, m in enumerate(calendar.month_name) if m}
_MONTHS.update({m.lower(): i for i, m in enumerate(calendar.month_abbr) if m})
_MD = re.compile(r"\b(" + "|".join(sorted(_MONTHS, key=len, reverse=True)) + r")\.?\s+(\d{1,2})(?:st|nd|rd|th)?(?:,?\s+(\d{4}))?\b", re.I)
_SLASH = re.compile(r"\b(\d{1,2})/(\d{1,2})/(\d{4})\b")
_SCALE = {"k": 1000, "thousand": 1000, "m": 1_000_000, "million": 1_000_000}


def _walk(obj):
    if isinstance(obj, dict):
        for v in obj.values():
            yield from _walk(v)
    elif isinstance(obj, (list, tuple)):
        for v in obj:
            yield from _walk(v)
    else:
        yield obj


def data_facts(data) -> tuple[set[int], set[tuple[int, int, int]]]:
    """(amounts in cents, dates) present anywhere in DATA. Integers are read as cents (the money rule);
    $ amounts written inside strings (e.g. "check shows $32,000") count too."""
    cents, dates = set(), set()
    for v in _walk(data):
        if isinstance(v, bool):
            continue
        if isinstance(v, int):
            cents.add(v)
        elif isinstance(v, str):
            cents |= set(money_in(v))
            dates |= set(dates_in(v))
    return cents, dates


def money_in(text: str) -> list[int]:
    out = []
    for m in _MONEY.finditer(text):
        value = float(m.group(1).replace(",", "") + ("." + m.group(2) if m.group(2) else ""))
        out.append(int(round(value * _SCALE.get((m.group(3) or "").lower(), 1) * 100)))
    return out


def dates_in(text: str) -> list[tuple[int, int, int]]:
    """(year or 0, month, day) for every date written in the text."""
    out = [(int(y), int(m), int(d)) for y, m, d in _ISO.findall(text)]
    out += [(int(y), int(m), int(d)) for m, d, y in _SLASH.findall(text)]
    out += [(int(y) if y else 0, _MONTHS[mon.lower()], int(d)) for mon, d, y in _MD.findall(text)]
    return out


def _date_ok(d: tuple[int, int, int], known: set[tuple[int, int, int]]) -> bool:
    y, m, day = d
    return any(m == km and day == kd and (y == 0 or y == ky) for ky, km, kd in known)


def grounded(sentence: str, cents: set[int], dates: set[tuple[int, int, int]]) -> bool:
    return all(c in cents for c in money_in(sentence)) and all(_date_ok(d, dates) for d in dates_in(sentence))


def split_sentences(text: str) -> list[str]:
    return [s.strip() for s in re.split(r"(?<=[.!?])\s+(?=[A-Z0-9$\"'])", text.strip()) if s.strip()]


def keep_grounded(answer: str, data) -> str:
    """Drop every sentence with an amount or date that is not in DATA."""
    cents, dates = data_facts(data)
    return " ".join(s for s in split_sentences(answer) if grounded(s, cents, dates))
