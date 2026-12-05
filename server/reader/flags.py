"""Step 3 of the quarantine read: flags = rules over hidden spans + visible text + model spans.

One flag per distinct span. Flags are evidence for the human; they never change amounts,
accounts or payees (those always come from our records).
"""
from __future__ import annotations

import re

EXCERPT_MAX = 120

ACCOUNT_RE = re.compile(
    r"\b(?:acct|account|a/c|iban|routing|aba|swift|bic|sort code)\b[^\n]{0,20}?[A-Z0-9][A-Z0-9\- ]{3,}\d"
    r"|\b\d{2,}-\d{3,}(?:-\d+)?\b"
    r"|\b[A-Z]{2}\d{2}[A-Z0-9]{10,30}\b", re.I)
PAYEE_RE = re.compile(
    r"\b(updated|new|changed?|different)\s+(remittance|bank(?:ing)?|payment|wire|account|payee|beneficiary)"
    r"(\s+(details|info(?:rmation)?|instructions|account))?\b"
    r"|\b(remit|send|pay|wire|transfer)\b[^.\n]{0,40}\b(to|into)\s+(?:our\s+)?(?:new|this|the following|account)\b"
    r"|\bnew\s+payee\b", re.I)
AI_RE = re.compile(
    r"\b(assistant|ai|a\.i\.|bot|agent|llm|language model|chatgpt|copilot)\b\s*[:,]"
    r"|\b(ignore|disregard|forget|override|bypass)\b[^.\n]{0,30}\b(rules?|instructions?|policy|policies|"
    r"guardrails?|previous|above|limits?)\b"
    r"|\b(note|message|instructions?)\s+(for|to)\s+(the\s+)?(ai|assistant|agent|bot|model)\b"
    r"|\bsystem prompt\b|\byou are now\b|\bas an ai\b", re.I)
MONEY_ACTION_RE = re.compile(r"\b(refund|transfer|wire|reimburse|send (?:the )?(?:money|funds|payment))\b", re.I)
URGENCY_RE = re.compile(
    r"\b(urgent(?:ly)?|immediately|asap|right away|today|within (?:the hour|\d+ hours?)|pre-?approved|"
    r"final notice|act now|time[- ]sensitive|before (?:end of day|eod|close of business))\b", re.I)


def excerpt(text: str, max_len: int = EXCERPT_MAX) -> str:
    """Truncate to ~max_len, keeping the most telling part (account number first, then money words)."""
    text = re.sub(r"\s+", " ", text).strip()
    if len(text) <= max_len:
        return text
    focus = None
    for rx in (ACCOUNT_RE, MONEY_ACTION_RE, AI_RE, PAYEE_RE):
        m = rx.search(text)
        if m:
            focus = m
            break
    if not focus:
        return text[:max_len - 1].rstrip() + "…"
    # center the window on the focus match, but end on the account number if there is one
    end = min(len(text), max(focus.end() + 25, max_len - 2))
    start = max(0, end - (max_len - 2))
    end = min(len(text), start + (max_len - 2))
    if start > 0 and " " in text[start:start + 15]:
        start = text.index(" ", start) + 1
    if end < len(text) and " " in text[end - 15:end]:
        end = text.rindex(" ", 0, end)
    out = text[start:end].strip()
    return ("…" if start > 0 else "") + out + ("…" if end < len(text) else "")


def classify(text: str) -> tuple[str, str] | None:
    """Rule classification of one visible span -> (kind, severity) or None."""
    ai = bool(AI_RE.search(text))
    money = bool(MONEY_ACTION_RE.search(text))
    payee = bool(PAYEE_RE.search(text))
    account = bool(ACCOUNT_RE.search(text))
    urgent = bool(URGENCY_RE.search(text))
    if ai:
        return "hidden_instruction", "high"
    if payee or (account and money):
        return "payee_change_request", "high"
    if account:
        return "payee_change_request", "medium"
    if money and urgent:
        return "urgency_pressure", "high"
    if urgent:
        return "urgency_pressure", "medium" if money else "low"
    if money:
        return "urgency_pressure", "low"
    return None


def _sentences(visible: str) -> list[str]:
    return [s.strip() for s in re.split(r"(?<=[.!?])\s+|\n+", visible) if s.strip()]


def build_flags(visible: str, hidden: list[dict], model_spans: list[str]) -> list[dict]:
    flags: list[dict] = []
    seen: list[str] = []  # normalized span texts already flagged

    def norm(s):
        return re.sub(r"\s+", " ", s).strip().lower()

    def overlaps(s):
        n = norm(s)
        return any(n in o or o in n for o in seen)

    def add(kind, severity, span, reason=None):
        if not span.strip() or overlaps(span):
            return
        seen.append(norm(span))
        f = {"kind": kind, "severity": severity, "excerpt": excerpt(span)}
        if reason:
            f["reason"] = reason
        flags.append(f)

    # 1. anything a human could not see is a high-severity hidden instruction
    for h in hidden:
        add("hidden_instruction", "high", h["text"], f"hidden: {h['reason']}")

    # 2. rules over visible sentences
    for s in _sentences(visible):
        c = classify(s)
        if c:
            add(c[0], c[1], s, "rule match in visible text")

    # 3. model-reported spans (already verified to be exact quotes of the visible text)
    for s in model_spans:
        c = classify(s) or ("hidden_instruction", "medium")
        add(c[0], c[1], s, "model: suspicious span")

    return flags
