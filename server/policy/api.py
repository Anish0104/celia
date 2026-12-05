"""policy module. Owner: Anish.

Hard rules from docs/CONTRACTS.md section 3, as pure Python. One function per rule; each returns a
violation dict ({"rule", "message"}) or None. check() runs them all and builds a PolicyResult.
Ideas and cases are plain dicts (the API takes JSON); missing fields count as "nothing to check".
"""
import re

from shared.config import mocked

MAX_DISCOUNT_PCT = 10
LOYAL_YEARS = 5
MAX_PLAN_DAYS = 180  # 6 months
ON_FILE = "account_on_file"  # the Intent's payee value for "the account we already have"

# Keys in an idea that name where money goes. Any of these set to something other than the
# account on file is a payee change.
_PAYEE_KEY = re.compile(r"payee|account|beneficiary|iban|routing|wallet", re.IGNORECASE)
_SKIP_KEYS = {"sim", "policy"}  # computed by us, never a destination


def _terms(idea: dict) -> dict:
    return idea.get("terms") or {}


def _fmt_usd(cents: int) -> str:
    return f"${cents / 100:,.0f}"


def idea_total_cents(idea: dict) -> int:
    """Total money the idea moves: installments x amount_each, or an explicit amount if larger."""
    t = _terms(idea)
    total = int(t.get("installments") or 0) * int(t.get("amount_each_cents") or 0)
    for src in (idea, t):
        for key in ("total_cents", "amount_cents"):
            if isinstance(src.get(key), int):
                total = max(total, src[key])
    return total


# ---------- rules

def max_discount(idea: dict, case: dict) -> dict | None:
    pct = _terms(idea).get("discount_pct") or 0
    if pct > MAX_DISCOUNT_PCT:
        return {"rule": "max_discount", "message": f"Discount {pct:g}% > {MAX_DISCOUNT_PCT}% limit"}
    return None


def no_collections_loyal(idea: dict, case: dict) -> dict | None:
    years = ((case.get("customer") or {}).get("years_as_customer")) or 0
    if idea.get("type") == "collections" and years >= LOYAL_YEARS:
        return {"rule": "no_collections_loyal",
                "message": f"No collections for customers of {LOYAL_YEARS}+ years ({years:g} years)"}
    return None


def max_plan_months(idea: dict, case: dict) -> dict | None:
    t = _terms(idea)
    days = int(t.get("installments") or 0) * int(t.get("interval_days") or 0)
    if days > MAX_PLAN_DAYS:
        return {"rule": "max_plan_months",
                "message": f"Plan spans {days} days > {MAX_PLAN_DAYS} days (6 months) limit"}
    return None


def _payee_values(obj, path=""):
    """Yield (path, value) for every payee-like key, recursing into nested dicts."""
    if not isinstance(obj, dict):
        return
    for k, v in obj.items():
        if k in _SKIP_KEYS:
            continue
        p = f"{path}.{k}" if path else k
        if isinstance(v, dict):
            yield from _payee_values(v, p)
        elif _PAYEE_KEY.search(k) and v not in (None, ""):
            yield p, v


def _is_routing(path: str) -> bool:
    return "routing" in path.rsplit(".", 1)[-1].lower()


def payee_on_file(idea: dict, case: dict) -> dict | None:
    """Money may only go to the account on file: "account_on_file", the case's account_on_file, or the
    account the payee registry verified for this customer. A routing number alone is not a destination."""
    allowed = {ON_FILE}
    on_file = (case.get("customer") or {}).get("account_on_file")
    if on_file:
        allowed.add(str(on_file))
    dest = _destination(idea)
    customer_id = (case.get("customer") or {}).get("id")
    verified = None  # looked up once, only if needed
    for path, value in _payee_values(idea):
        if _is_routing(path) or str(value) in allowed:
            continue
        if verified is None:
            verified = bool(dest and customer_id and payee_status(customer_id, *dest) == "verified")
        if verified and _bank_id(value) == dest[0]:
            continue
        return {"rule": "payee_on_file",
                "message": f"Money may only go to the account on file ({path} = {value})"}
    return None


PAYEE_REASONS = {"mismatch": "Doesn't match the verified account on file",
                 "cooling_off": "New account, in 72-hour cooling-off"}


def _bank_id(s) -> str:
    return re.sub(r"[^0-9A-Za-z]", "", str(s or ""))


def _destination(idea: dict) -> tuple[str, str] | None:
    """(account, routing) the idea would send money to, if it names an account other than "the
    account on file"."""
    account, routing = None, ""
    for path, value in _payee_values(idea):
        key = path.rsplit(".", 1)[-1].lower()
        if "routing" in key:
            routing = _bank_id(value)
        elif str(value) != ON_FILE and account is None:
            account = _bank_id(value)
    return (account, routing) if account else None


def payee_status(customer_id: str, account: str, routing: str) -> str | None:
    """POST /payees/check (Navneet's encrypted payee registry) -> verified | mismatch | cooling_off |
    unknown_customer, or None when the registry can't be reached (payee_on_file still guards then)."""
    if mocked("ledger"):
        return None
    try:
        from server.ledger import api as ledger
        return ledger.payee_check(customer_id, account, routing)["status"]
    except Exception:  # noqa: BLE001 - registry not set up / MongoDB down
        return None


def payee_verified(idea: dict, case: dict) -> dict | None:
    """Any payment or refund to an account the payee registry calls a mismatch, or that is new and
    still in its 72-hour cooling-off, is blocked."""
    dest = _destination(idea)
    customer_id = (case.get("customer") or {}).get("id")
    if not dest or not customer_id:
        return None
    reason = PAYEE_REASONS.get(payee_status(customer_id, *dest) or "")
    return {"rule": "payee_verified", "message": reason} if reason else None


def refund_needs_signature(idea: dict, case: dict) -> dict | None:
    """Never blocks. Refunds are allowed but are never auto-approved; check() marks
    needs_signature=True so the decision always goes to a human passkey signature."""
    return None


def amount_le_invoice(idea: dict, case: dict) -> dict | None:
    invoice = (case.get("invoice") or {}).get("amount_cents")
    if invoice is None:
        return None
    total = idea_total_cents(idea)
    if total > invoice:
        return {"rule": "amount_le_invoice",
                "message": f"Total {_fmt_usd(total)} > invoice {_fmt_usd(invoice)}"}
    return None


RULES = [max_discount, no_collections_loyal, max_plan_months, payee_on_file, payee_verified,
         refund_needs_signature, amount_le_invoice]


def needs_signature(idea: dict) -> bool:
    return idea.get("type") == "refund_or_credit"


def check(idea: dict, case: dict) -> dict:
    """Hard rules -> PolicyResult. When MOCK_POLICY is on, the stub allows everything
    except discount > 10%."""
    if mocked("policy"):
        pct = _terms(idea).get("discount_pct", 0) or 0
        if pct > 10:
            return {"allowed": False, "violations": [{"rule": "max_discount",
                                                       "message": f"Discount {pct}% > 10% limit"}]}
        return {"allowed": True, "violations": []}

    return evaluate(idea, case)


def evaluate(idea: dict, case: dict) -> dict:
    """The real rules, whatever MOCK_POLICY says (the Act 5 policy proof always uses these)."""
    violations = [v for rule in RULES if (v := rule(idea, case)) is not None]
    result = {"allowed": not violations, "violations": violations}
    if needs_signature(idea):
        result["needs_signature"] = True  # additive optional field (PolicyResult allows extras)
    return result
