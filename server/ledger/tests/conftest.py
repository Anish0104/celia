import os
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[3]))
os.environ.setdefault("MOCK", "1")


@pytest.fixture
def ledger(tmp_path, monkeypatch):
    """Real ledger on JSONL in a temp dir, with a temp dev key. Never touches Atlas."""
    monkeypatch.setenv("MOCK_LEDGER", "0")
    monkeypatch.setenv("MV_STATE_DIR", str(tmp_path))
    monkeypatch.setenv("LEDGER_DEV_KEY_FILE", str(tmp_path / "dev_key"))
    for var in ("MONGODB_URI", "MONGODB_ADMIN_URI", "LEDGER_SIGNING_KEY", "LEDGER_RETIRED_KEYS",
                "PAYEE_MASTER_KEY"):
        monkeypatch.delenv(var, raising=False)  # the developer's .env must never reach a test
    from server.ledger import api, keys
    keys.signing_key.cache_clear()
    api.reset_store()
    yield api
    api.reset_store()
    keys.signing_key.cache_clear()
