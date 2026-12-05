import os
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[3]))
os.environ.setdefault("MOCK", "1")


@pytest.fixture
def real(tmp_path, monkeypatch):
    """Real decision engine + real ledger on temp files. Other modules stay on their stubs."""
    monkeypatch.setenv("MOCK_DECISION", "0")
    monkeypatch.setenv("MOCK_LEDGER", "0")
    for m in ("READER", "TRUST", "LEARNING", "CONTEXT", "POLICY"):  # teammates' stubs: known inputs
        monkeypatch.setenv(f"MOCK_{m}", "1")
    monkeypatch.setenv("MV_STATE_DIR", str(tmp_path))
    monkeypatch.setenv("LEDGER_DEV_KEY_FILE", str(tmp_path / "dev_key"))
    for var in ("MONGODB_URI", "MONGODB_ADMIN_URI", "LEDGER_SIGNING_KEY", "LEDGER_RETIRED_KEYS",
                "PAYEE_MASTER_KEY"):
        monkeypatch.delenv(var, raising=False)  # the developer's .env must never reach a test
    from server.ledger import api as ledger, keys
    keys.signing_key.cache_clear()
    ledger.reset_store()
    from server.decision import api, model
    model.load.cache_clear()
    yield api
    ledger.reset_store()
