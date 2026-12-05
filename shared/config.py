"""MOCK switches. MOCK=1 (default) mocks everything; MOCK_<MODULE>=0 turns one module real."""
import os
from dotenv import load_dotenv

load_dotenv()

MODULES = ["reader", "decision", "policy", "trust", "signing", "payments", "context", "twin",
           "ledger", "learning", "backtest", "attack_eval"]


def _truthy(v: str) -> bool:
    return v.strip().lower() not in ("0", "false", "no", "off", "")


def mocked(module: str) -> bool:
    v = os.getenv(f"MOCK_{module.upper()}")
    if v is None:
        v = os.getenv("MOCK", "1")
    return _truthy(v)


def status() -> dict:
    return {m: ("mock" if mocked(m) else "real") for m in MODULES}
