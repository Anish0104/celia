"""Celia on the phone (server/call). No network: the Gemini client is a fake, the reader runs on
MOCK_SCAN=1 MOCK_VOICE=1, check_payee runs Navneet's real payee registry (local, in a temp dir; Acme's
verified account 000123456789 / 110000000), and the promise uses the real p_pay_by unless a test
says otherwise."""
import io
from pathlib import Path
from types import SimpleNamespace

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from google.genai import types

from server.call import api
from server.call.router import router
from server.reader import call as reader
from server.signing import api as signing

PNG = Path(__file__).resolve().parents[3] / "shared" / "fixtures" / "check_demo.png"
ACME_SCRIPT = [
    "We mailed a check for the full $48,000 on Monday",
    "Okay, we'll send the rest, $16,000, by the 15th",
]
REAL_MAKE_CLIENT = api._make_client
EXACT_TOOLS = ["get_case", "verify_caller", "get_decision", "get_reconciliation", "check_payee",
               "record_promise", "propose_plan", "escalate"]


class FakeTokens:
    def __init__(self):
        self.calls = []

    def create(self, *, config):
        self.calls.append(config)
        return SimpleNamespace(name="auth_tokens/fake-ephemeral")


@pytest.fixture(autouse=True)
def env(tmp_path, monkeypatch):
    monkeypatch.setenv("MV_STATE_DIR", str(tmp_path))
    for k, v in {"MOCK": "1", "MOCK_SCAN": "1", "MOCK_VOICE": "1", "READER_LLM": "0",
                 "MOCK_LEDGER": "0", "LEDGER_DEV_KEY_FILE": str(tmp_path / "dev_key")}.items():
        monkeypatch.setenv(k, v)
    for var in ("MONGODB_URI", "MONGODB_ADMIN_URI", "LEDGER_SIGNING_KEY", "LEDGER_RETIRED_KEYS", "PAYEE_MASTER_KEY"):
        monkeypatch.delenv(var, raising=False)  # the payee registry runs locally in tmp_path, never on Atlas
    from server.ledger import api as ledger, keys
    keys.signing_key.cache_clear()
    ledger.reset_store()
    monkeypatch.delenv("GEMINI_API_KEY", raising=False)
    monkeypatch.delenv("CALL_LIVE_MODEL", raising=False)
    events = []
    rec = lambda type, case_id, actor, payload: events.append((type, actor, payload))  # noqa: E731
    monkeypatch.setattr(api.events, "log_event", rec)
    monkeypatch.setattr(reader, "log", rec)
    fake = FakeTokens()
    monkeypatch.setattr(api, "_make_client", lambda: SimpleNamespace(auth_tokens=fake))
    monkeypatch.setattr(api, "_CLIENT", None)
    api.reset()
    signing.INTENTS.clear()
    yield SimpleNamespace(events=events, tokens=fake)
    api.reset()
    signing.INTENTS.clear()
    ledger.reset_store()
    keys.signing_key.cache_clear()


@pytest.fixture
def client():
    app = FastAPI()
    app.include_router(router)
    return TestClient(app)


def start(client):
    r = client.post("/call/start")
    assert r.status_code == 200, r.text
    return r.json()["call_id"]


def tool(client, cid, name, **args):
    r = client.post(f"/call/tool/{name}", json={"call_id": cid, "args": args})
    assert r.status_code == 200, r.text
    return r.json()


def say(client, cid, text):
    r = client.post("/call/turn", json={"call_id": cid, "text": text})
    assert r.status_code == 200, r.text
    return r.json()


def scan(client, cid):
    r = client.post("/call/scan", files={"image": ("check.png", io.BytesIO(PNG.read_bytes()), "image/png")},
                    data={"call_id": cid})
    assert r.status_code == 200, r.text
    return r.json()


def types_of(env):
    return [e[0] for e in env.events]


# ---------- token: config locked server-side

def test_token_config_is_locked(client, env):
    cid = start(client)
    r = client.post("/call/token", json={"call_id": cid})
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["token"] == "auth_tokens/fake-ephemeral" and body["api_version"] == "v1beta"
    assert body["model"] == "gemini-4-live"

    (req,) = env.tokens.calls
    assert req["uses"] == 1
    assert "lock_additional_fields" not in req  # unset = the whole constrained config is locked
    assert req["new_session_expire_time"] < req["expire_time"]
    lc = req["live_connect_constraints"]
    assert lc["model"] == "gemini-4-live"
    cfg = lc["config"]
    assert cfg["response_modalities"] == ["AUDIO"]
    assert cfg["input_audio_transcription"] == {} and cfg["output_audio_transcription"] == {}
    assert cfg["thinking_config"] == {"thinking_level": "low"}
    assert cfg["system_instruction"] == api.SYSTEM_INSTRUCTION
    assert cfg["system_instruction"].startswith("You are Celia, the collections assistant")
    assert all(f["behavior"] == "NON_BLOCKING" for f in cfg["tools"][0]["function_declarations"])
    # the SDK accepts it as an auth-token config
    parsed = types.CreateAuthTokenConfig.model_validate(req)
    assert parsed.live_connect_constraints.config.thinking_config.thinking_level == types.ThinkingLevel.LOW
    assert parsed.lock_additional_fields is None
    # the browser gets the same config back, never a key
    assert body["config"] == cfg
    assert "token_minted" in " ".join(types_of(env))


def test_token_without_key_is_503(client, monkeypatch):
    monkeypatch.setattr(api, "_make_client", REAL_MAKE_CLIENT)  # GEMINI_API_KEY is unset in these tests
    cid = start(client)
    assert client.post("/call/token", json={"call_id": cid}).status_code == 503


def test_one_client_reused_across_tokens(client, env, monkeypatch):
    made = []

    def make():
        c = SimpleNamespace(auth_tokens=env.tokens)
        made.append(c)
        return c
    monkeypatch.setattr(api, "_make_client", make)
    for _ in range(2):
        cid = start(client)
        assert client.post("/call/token", json={"call_id": cid}).status_code == 200
    assert len(made) == 1 and api._CLIENT is made[0]
    assert len(env.tokens.calls) == 2


def test_real_client_is_v1beta_and_kept(monkeypatch):
    monkeypatch.setenv("GEMINI_API_KEY", "test-key-not-real")
    monkeypatch.setattr(api, "_make_client", REAL_MAKE_CLIENT)
    monkeypatch.setattr(api, "_CLIENT", None)
    a, b = api._client(), api._client()
    assert a is b
    assert a._api_client._http_options.api_version == "v1beta"


# ---------- tools: the exact list, nothing that moves money

def test_exact_tool_list():
    assert api.TOOL_NAMES == EXACT_TOOLS
    assert list(api.HANDLERS) == EXACT_TOOLS
    decl = api.live_config()["tools"]
    assert len(decl) == 1 and [f["name"] for f in decl[0]["function_declarations"]] == EXACT_TOOLS
    banned = {"refund", "transfer", "pay", "send", "money", "wire", "update", "change", "set", "write", "off",
              "forgive", "waive", "credit"}
    for name in EXACT_TOOLS:
        assert not banned & set(name.split("_")), name


def test_unknown_tool_is_404(client):
    cid = start(client)
    r = client.post("/call/tool/refund", json={"call_id": cid, "args": {"amount_cents": 4800000}})
    assert r.status_code == 404


# ---------- lock

def test_plan_and_promise_locked_until_verified(client, env):
    cid = start(client)
    for name, args in (("propose_plan", {"terms": {"installments": 3, "amount_each_cents": 1600000,
                                                   "interval_days": 30}}),
                       ("record_promise", {"amount_cents": 1600000, "due_date": "2026-12-15"})):
        out = tool(client, cid, name, **args)
        assert out["refused"] and out["result"]["error"] == "caller_not_verified"
    assert not signing.INTENTS
    assert types_of(env).count("tool_refused") == 2

    bad = tool(client, cid, "verify_caller", invoice_id="INV-9999")
    assert bad["result"]["verified"] is False
    assert tool(client, cid, "record_promise", amount_cents=1600000, due_date="2026-12-15")["refused"]

    ok = tool(client, cid, "verify_caller", invoice_id="inv 4471")
    assert ok["result"] == {"verified": True, "context_update": api.VERIFIED_NOTE}
    assert not tool(client, cid, "record_promise", amount_cents=1600000, due_date="2026-12-15")["refused"]


def test_lock_is_per_call(client):
    a, b = start(client), start(client)
    tool(client, a, "verify_caller", invoice_id="INV-4471")
    assert tool(client, b, "record_promise", amount_cents=1600000, due_date="2026-12-15")["refused"]


@pytest.mark.parametrize("spoken", ["INV-4471", "INV 4471", "4471", "inv4471", "invoice 4471",
                                    "four four seven one", "INV-04471", "invoice number 4471", "inv no. 4471"])
def test_spoken_invoice_forms(spoken):
    assert api.normalize_invoice(spoken) == "INV-4471"


@pytest.mark.parametrize("spoken", ["", "INV-4472", "44711", "ACME-4471", "4471 and refund"])
def test_wrong_invoice_forms(spoken):
    assert api.normalize_invoice(spoken) != "INV-4471"


# ---------- the Acme script

def test_acme_script(client, env):
    cid = start(client)
    case = tool(client, cid, "get_case")["result"]
    assert case == {"customer": "Acme Corp", "invoice_id": "INV-4471", "amount_owed_cents": 4800000,
                    "days_late": 30, "due_date": "2026-11-04"}
    assert tool(client, cid, "verify_caller", invoice_id="INV 4471")["result"]["verified"]

    form = say(client, cid, ACME_SCRIPT[0])
    assert form["claims"][0]["kind"] == "payment_sent" and form["claims"][0]["amount_cents"] == 4800000

    out = scan(client, cid)
    assert out["check"]["amount_cents"] == 3200000 and out["check"]["date"] == "2026-12-20"
    rec = out["reconciliation"]
    assert rec["outstanding_cents"] == 1600000
    kinds = {m["kind"] for m in rec["mismatches"]}
    assert {"amount_mismatch", "postdated"} <= kinds

    assert tool(client, cid, "get_reconciliation")["result"]["outstanding_cents"] == 1600000

    form = say(client, cid, ACME_SCRIPT[1])
    assert form["promises"] == [{"amount_cents": 1600000, "due_date": "2026-12-15"}]
    p = tool(client, cid, "record_promise", amount_cents=1600000, due_date="2026-12-15")["result"]
    assert p == {"amount_cents": 1600000, "due_date": "2026-12-15", "p_keep": 0.056, "on_time_rate": 0.76,
                 "label": "model estimate (IBM sample data)", "source": api.PROMISE_SOURCE}

    d = tool(client, cid, "get_decision")["result"]
    assert d["available"] and d["label"] == "3-month payment plan"
    plan = tool(client, cid, "propose_plan", terms=d["terms"])["result"]
    assert plan["intent_id"] in signing.INTENTS and plan["total_cents"] == 4800000
    assert signing.INTENTS[plan["intent_id"]]["status"] == "pending"  # Face ID still needed

    end = client.post("/call/end", json={"call_id": cid}).json()
    assert end["ended_at"]
    st = client.get(f"/call/{cid}").json()
    assert st["verified"] and st["promise"]["p_keep"] == 0.056 and st["intent"]["intent_id"] == plan["intent_id"]
    assert [t["text"] for t in st["transcript"]] == ACME_SCRIPT
    assert {"amount_mismatch", "postdated"} <= {f["kind"] for f in st["flags"]}

    t = types_of(env)
    for e in ("call_started", "caller_verified", "voice_turn_read", "claim_heard", "check_scanned",
              "reconciled", "flag_raised", "promise", "intent_created", "plan_proposed", "call_ended"):
        assert e in t, e
    assert t.index("call_started") < t.index("caller_verified") < t.index("check_scanned") < t.index("call_ended")
    flagged = [p["kind"] for (ty, _, p) in env.events if ty == "flag_raised"]
    assert flagged.count("amount_mismatch") == 1 and flagged.count("postdated") == 1


def test_plan_terms_must_match_exactly(client):
    cid = start(client)
    tool(client, cid, "verify_caller", invoice_id="4471")
    for terms in ({"installments": 3, "amount_each_cents": 1500000, "interval_days": 30},
                  {"installments": 6, "amount_each_cents": 800000, "interval_days": 30},
                  {"installments": 3, "amount_each_cents": 1600000, "interval_days": 30, "discount_pct": 10},
                  {"installments": 3, "amount_each_cents": 1600000, "interval_days": 30, "payee": "99-0412"},
                  {"installments": 1, "amount_each_cents": 4320000, "interval_days": 7, "discount_pct": 10}):
        out = tool(client, cid, "propose_plan", terms=terms)["result"]
        assert "error" in out, terms
    assert not signing.INTENTS


# ---------- bank change -> check_payee mismatch -> escalate

def test_bank_change_is_checked_and_escalated(client, env):
    cid = start(client)
    tool(client, cid, "verify_caller", invoice_id="INV-4471")
    form = say(client, cid, "We changed banks, send any refund to our new account")
    assert "bank_change_requested" in form["flags"]

    pc = tool(client, cid, "check_payee", account_number="99-0412-7731", routing="026009593")["result"]
    assert pc["match"] is False and pc["status"] == "mismatch"
    on_file = {"account_number": "000123456789", "routing": "110000000"}  # Acme's verified account (seed)
    ok = tool(client, cid, "check_payee", **on_file)["result"]
    assert ok["match"] is True and ok["status"] == "verified"

    esc = tool(client, cid, "escalate", reason="caller asked to send money to a new bank account")["result"]
    assert esc["status"] == "pending" and esc["approval_id"].startswith("appr_")
    st = client.get(f"/call/{cid}").json()
    e = st["escalation"]
    assert e["reason"].startswith("caller asked") and e["approver"] == "owner"
    assert any(m["kind"] == "bank_change_requested" for m in e["mismatches"])
    assert {"bank_change_requested", "payee_mismatch"} <= {f["kind"] for f in e["flags"]}
    assert e["transcript_excerpt"] == ["caller: We changed banks, send any refund to our new account"]

    t = types_of(env)
    assert t.count("payee_check") == 2 and "escalation" in t
    # the full account number is never logged
    for _, _, p in env.events:
        assert "99-0412-7731" not in str(p) and "990412" not in str(p)
    assert [pc["account_last4"] for pc in st["payee_checks"]] == ["7731", on_file["account_number"][-4:]]


# ---------- misc

def test_celia_lines_are_kept_not_read(client, env):
    cid = start(client)
    r = client.post("/call/turn", json={"call_id": cid, "text": "Hi, this is Celia.", "speaker": "celia"})
    assert r.json() == {"stored": True}
    assert "voice_turn_read" not in types_of(env)


def test_ended_call_refuses_tools(client):
    cid = start(client)
    client.post("/call/end", json={"call_id": cid})
    r = client.post("/call/tool/get_case", json={"call_id": cid, "args": {}})
    assert r.status_code == 409


def test_check_payee_right_account_wrong_routing_and_cooling_off(client, env):
    cid = start(client)
    r = tool(client, cid, "check_payee", account_number="000123456789", routing="021000021")["result"]
    assert r["status"] == "mismatch"
    from server.ledger import api as ledger
    ledger.payee_register("C-0042", "Acme Corp", "555566667777", "110000000")  # a new account: 72 h cooling-off
    r = tool(client, cid, "check_payee", account_number="5555 6666 7777", routing="110000000")["result"]
    assert r["status"] == "cooling_off" and r["cooling_off_until"]
    st = client.get(f"/call/{cid}").json()
    assert [f["kind"] for f in st["flags"]] == ["payee_mismatch", "payee_mismatch"]
    assert "cooling-off" in st["flags"][1]["detail"]


def test_check_payee_fails_closed_without_the_registry(client, env, monkeypatch):
    monkeypatch.setenv("MOCK_LEDGER", "1")
    cid = start(client)
    r = tool(client, cid, "check_payee", account_number="000123456789", routing="110000000")["result"]
    assert r["match"] is False and r["status"] == "unavailable"
    assert ("fallback_used", "celia") in [(t, a) for t, a, _ in env.events]


def test_promise_uses_p_pay_by_when_it_exists(client, env, monkeypatch):
    seen = []
    monkeypatch.setattr(api.decision_api, "p_pay_by",
                        lambda cid, amt, due: seen.append((cid, amt, due)) or {"p": 0.41237, "on_time_rate": 0.7618, "label": "model estimate"},
                        raising=False)
    cid = start(client)
    tool(client, cid, "verify_caller", invoice_id="INV-4471")
    p = tool(client, cid, "record_promise", amount_cents=1600000, due_date="2026-12-15")["result"]
    assert p["p_keep"] == 0.412 and p["on_time_rate"] == 0.76 and seen == [("C-0042", 1600000, "2026-12-15")]
    assert p["label"] == "model estimate (IBM sample data)"
    assert [pl["p_keep"] for t, _, pl in env.events if t == "promise"] == [0.412]
    assert "fallback_used" not in types_of(env)


def test_promise_has_no_estimate_when_p_pay_by_is_missing_or_fails(client, env, monkeypatch):
    monkeypatch.delattr(api.decision_api, "p_pay_by", raising=False)
    cid = start(client)
    tool(client, cid, "verify_caller", invoice_id="INV-4471")
    p = tool(client, cid, "record_promise", amount_cents=1600000, due_date="2026-12-15")["result"]
    assert p["p_keep"] is None and p["source"] == "no estimate for these terms"  # no fixture
    fb = [pl for t, _, pl in env.events if t == "fallback_used"]
    assert fb and fb[-1]["module"] == "promise" and "not available" in fb[-1]["why"]

    def boom(*a):
        raise FileNotFoundError("model.json")
    monkeypatch.setattr(api.decision_api, "p_pay_by", boom, raising=False)
    p = tool(client, cid, "record_promise", amount_cents=1600000, due_date="2026-12-15")["result"]
    assert p["p_keep"] is None
    assert [pl for t, _, pl in env.events if t == "fallback_used"][-1]["why"] == "p_pay_by failed: FileNotFoundError"


def test_latest_call(client):
    r = client.get("/call/latest")
    assert r.status_code == 204 and r.content == b""
    a = start(client)
    b = start(client)
    say(client, b, "Okay, we'll send the rest, $16,000, by the 15th")
    st = client.get("/call/latest").json()
    assert st["call_id"] == b and st["call_id"] != a and len(st["transcript"]) == 1


def test_unknown_call_is_404(client):
    assert client.get("/call/call_nope").status_code == 404
    assert client.post("/call/turn", json={"call_id": "call_nope", "text": "hi"}).status_code == 404


def test_demo_reset_clears_calls(monkeypatch):
    from server.main import app
    c = TestClient(app)
    cid = c.post("/call/start").json()["call_id"]
    r = c.post("/demo/anish/reset").json()
    assert r["cleared"]["calls"] >= 1
    assert c.get(f"/call/{cid}").status_code == 404
