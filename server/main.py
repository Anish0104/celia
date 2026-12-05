"""Moneyverse API. Owner: Anish. Mounts every module's router."""
import os
import re
from pathlib import Path

# DATA_DIR: where the running server writes its files (cases, trust state, ledger files, passkeys, Twin
# runs, ...). Unset = ./data as before. On Railway point it at a volume. The modules read MV_STATE_DIR
# and LEDGER_DEV_KEY_FILE, so map DATA_DIR onto those before anything is imported. Committed results
# (backtest, attack eval, Twin batch, demo seed) are still read from the repo's data/.
if os.getenv("DATA_DIR", "").strip():
    _data = Path(os.environ["DATA_DIR"]).expanduser().resolve()
    _data.mkdir(parents=True, exist_ok=True)
    os.environ["DATA_DIR"] = str(_data)
    os.environ.setdefault("MV_STATE_DIR", str(_data))
    os.environ.setdefault("LEDGER_DEV_KEY_FILE", str(_data / "ledger_dev_key"))

from fastapi import FastAPI  # noqa: E402 - after the DATA_DIR setup above
from fastapi.middleware.cors import CORSMiddleware  # noqa: E402

from shared.config import status  # noqa: E402
from server.reader.router import router as reader_router
from server.reader.call_router import router as reader_call_router
from server.decision.router import router as decision_router
from server.policy.router import router as policy_router
from server.trust.router import router as trust_router
from server.signing.router import router as signing_router
from server.payments.router import router as payments_router
from server.twin.router import router as twin_router
from server.context.router import router as context_router
from server.ledger.router import router as ledger_router
from server.learning.router import router as learning_router
from server.backtest.router import router as backtest_router
from server.attack_eval.router import router as attack_eval_router
from server.call.router import router as call_router

app = FastAPI(title="Moneyverse", version="0.1.0")



def cors_origins() -> tuple[list[str], str | None]:
    """CORS_ORIGINS: comma-separated origins (default http://localhost:3000); FRONTEND_ORIGIN is still read
    too. An entry with "*" (e.g. https://*.vercel.app for preview deployments) becomes a regex."""
    raw = os.getenv("CORS_ORIGINS", "").strip() or "http://localhost:3000"
    items = {o.strip().rstrip("/") for o in f"{raw},{os.getenv('FRONTEND_ORIGIN', '')}".split(",") if o.strip()}
    exact = sorted(o for o in items if "*" not in o)
    wild = [re.escape(o).replace(r"\*", "[^/]*") for o in sorted(items) if "*" in o]
    return exact, ("^(" + "|".join(wild) + ")$") if wild else None


# GET /events/stream (SSE) is a plain GET, so these headers are all EventSource needs cross-origin.
_exact, _regex = cors_origins()
app.add_middleware(CORSMiddleware, allow_origins=_exact, allow_origin_regex=_regex, allow_credentials=True,
                   allow_methods=["*"], allow_headers=["*"])

app.include_router(reader_router)
app.include_router(reader_call_router)
app.include_router(decision_router)
app.include_router(policy_router)
app.include_router(trust_router)
app.include_router(signing_router)
app.include_router(payments_router)
app.include_router(twin_router)
app.include_router(context_router)
app.include_router(ledger_router)
app.include_router(learning_router)
app.include_router(backtest_router)
app.include_router(attack_eval_router)
app.include_router(call_router)


@app.post("/demo/anish/reset")
def demo_reset():
    """Demo helper: forget Anish's in-memory state (intents, signatures, payments, judges' submissions, calls).
    Registered passkeys and the Twin's saved runs are kept."""
    from server.payments import api as payments
    from server.signing import api as signing
    from server.twin import submissions
    from server.call import api as call
    cleared = {"intents": len(signing.INTENTS), "payments": len(payments.PAYMENTS)}
    signing.INTENTS.clear()
    signing.SIGNATURES.clear()
    payments.PAYMENTS.clear()
    cleared["submissions"] = submissions.reset()
    cleared["calls"] = call.reset()
    return {"ok": True, "cleared": cleared}


@app.get("/health")
def health():
    return {"ok": True, "modules": status()}
