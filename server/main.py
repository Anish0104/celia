"""Moneyverse API. Owner: Anish. Mounts every module's router."""
import os

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from shared.config import status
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

# FRONTEND_ORIGIN may be a comma-separated list (e.g. Vercel production + preview URLs).
origins = {"http://localhost:3000"} | {
    o.strip().rstrip("/") for o in os.getenv("FRONTEND_ORIGIN", "").split(",") if o.strip()
}
app.add_middleware(CORSMiddleware, allow_origins=sorted(origins), allow_credentials=True,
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
