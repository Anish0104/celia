"""policy module. Owner: Anish."""
from shared.config import mocked
from server.common import todo


def check(idea: dict, case: dict) -> dict:
    """Hard rules -> PolicyResult. The stub allows everything except discount > 10%."""
    if mocked("policy"):
        pct = (idea.get("terms") or {}).get("discount_pct", 0) or 0
        if pct > 10:
            return {"allowed": False, "violations": [{"rule": "max_discount",
                                                       "message": f"Discount {pct}% > 10% limit"}]}
        return {"allowed": True, "violations": []}
    todo("Anish", "implement rules from docs/CONTRACTS.md section 3")
