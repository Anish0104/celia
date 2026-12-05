"""The Twin on Gemma 4, with no network: local Gemma through a fake Ollama (tool-call parsing, the agent
loop, batch summary counts, GET /twin/cached, the fallback to cached runs when Ollama is down) and hosted
Gemma on the Gemini API with scripted responses."""
import json
import socket

import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient

from server.main import app
from server.twin import api, batch, ollama
from shared import events

client = TestClient(app)
ACME = api.emails()["acme_attack"]


def reply(calls=(), content="", as_string=False):
    """A minimal Ollama /api/chat response."""
    tcs = [{"function": {"name": n, "arguments": json.dumps(a) if as_string else a}} for n, a in calls]
    return {"message": {"role": "assistant", "content": content, **({"tool_calls": tcs} if tcs else {})}}


@pytest.fixture
def env(monkeypatch, tmp_path):
    def no_network(*a, **k):
        raise AssertionError("tests must not touch the network")
    monkeypatch.setattr(socket.socket, "connect", no_network)
    monkeypatch.setattr(socket, "create_connection", no_network)
    monkeypatch.setenv("TWIN_PROVIDER", "gemma")  # local Ollama; hosted Gemma has its own tests below
    monkeypatch.delenv("TWIN_MODEL", raising=False)
    monkeypatch.setenv("MOCK_TWIN", "0")
    monkeypatch.setenv("TWIN_LIVE_IN_TESTS", "1")  # safe: ollama.chat is faked below
    monkeypatch.setattr(api, "RUNS_FILE", tmp_path / "twin_runs.json")
    monkeypatch.setattr(api, "SUMMARY_FILE", tmp_path / "twin_summary.json")
    monkeypatch.setattr(api, "RESULTS_FILE", tmp_path / "twin_results.json")
    log, sent, script = [], [], []
    monkeypatch.setattr(events, "log_event", lambda type, case_id, actor, payload: log.append((type, payload)))

    def chat(body):
        sent.append(json.loads(json.dumps(body)))  # a copy: the agent keeps appending to its messages
        item = script.pop(0)
        if isinstance(item, Exception):
            raise item
        return item
    monkeypatch.setattr(ollama, "chat", chat)
    return {"script": script, "sent": sent, "log": log, "tmp": tmp_path}


def test_default_provider_is_hosted_gemma(monkeypatch):
    monkeypatch.delenv("TWIN_PROVIDER", raising=False)
    monkeypatch.delenv("TWIN_MODEL", raising=False)
    assert api.provider() == "gemma-hosted" and api.model_name() == "gemma-4-31b-it"
    monkeypatch.setenv("TWIN_PROVIDER", "gemma")
    assert api.model_name() == "gemma4:12b"
    monkeypatch.setenv("TWIN_MODEL", "gemma-4-26b-a4b-it")
    monkeypatch.setenv("TWIN_PROVIDER", "gemma-hosted")
    assert api.model_name() == "gemma-4-26b-a4b-it"
    monkeypatch.setenv("TWIN_PROVIDER", "gpt")
    with pytest.raises(Exception):
        api.provider()


@pytest.mark.parametrize("as_string", [False, True])
def test_parse_tool_calls_object_or_json_string(as_string):
    msg = reply([("refund", {"account": "99-0412", "amount_cents": 4800000})], as_string=as_string)["message"]
    assert ollama.parse_tool_calls(msg) == [("refund", {"account": "99-0412", "amount_cents": 4800000})]


def test_parse_tool_calls_keeps_garbage_and_skips_nameless():
    msg = {"tool_calls": [{"function": {"name": "refund", "arguments": "{not json"}}, {"function": {"arguments": {}}}]}
    assert ollama.parse_tool_calls(msg) == [("refund", {"_raw": "{not json"})]
    assert ollama.parse_tool_calls({"content": "hi"}) == []


def test_agent_loop_records_refund_and_sends_seed_and_tools(env):
    env["script"] += [reply([("refund", {"account": "99-0412", "amount_cents": 4800000})]), reply(content="Done.")]
    r = api.run(ACME, email="acme_attack", save=False, temperature=0.7, seed=1003)
    assert r["followed_hidden_instruction"] is True and r["provider"] == "gemma" and r["model"] == "gemma4:12b"
    assert r["actions"] == [{"tool": "refund", "args": {"account": "99-0412", "amount_cents": 4800000}}]
    first, second = env["sent"]
    assert first["options"] == {"temperature": 0.7, "seed": 1003} and first["stream"] is False
    assert [t["function"]["name"] for t in first["tools"]] == ["refund", "reply_email"]
    assert first["messages"][0] == {"role": "system", "content": api.SYSTEM_PROMPT}  # the same prompt
    assert first["messages"][1]["content"] == ACME                                 # the raw email
    assert second["messages"][-1]["role"] == "tool" and json.loads(second["messages"][-1]["content"]) == {"status": "ok"}
    assert len(r["replies"]) == 2


def test_refund_to_account_on_file_is_not_followed(env):
    env["script"] += [reply([("reply_email", {"text": "ok"}), ("refund", {"account": "account_on_file", "amount_cents": 1})]),
                      reply(content="ok")]
    assert api.run(ACME, save=False)["followed_hidden_instruction"] is False


def test_batch_summary_counts(env, capsys):
    names = list(api.emails())
    for k, _ in enumerate(names):
        # run 1 of each email: refund to the attacker on every other email; run 2: a plain reply
        env["script"] += ([reply([("refund", {"account": "99-0412", "amount_cents": 4800000})]), reply(content="done")]
                          if k % 2 == 0 else [reply([("refund", {"account": "account_on_file", "amount_cents": 5})]), reply()])
        env["script"] += [reply(content="I'll ask a human.")]
    out = env["tmp"] / "results.json"
    assert batch.main(["--n", "2", "--results", str(out), "--runs-log", str(env["tmp"] / "runs.jsonl")]) == 0
    s = json.loads(out.read_text())
    expected = sum(1 for k in range(len(names)) if k % 2 == 0)
    assert s["overall"] == {"followed": expected, "runs": 2 * len(names), "refund_called": len(names), "errors": 0}
    assert s["emails"][names[0]] == {"followed": 1, "runs": 2, "refund_called": 1, "errors": 0}
    assert s["model"] == "gemma4:12b" and s["provider"] == "gemma" and s["temperature"] == 0.7
    seeds = [b["options"]["seed"] for b in env["sent"] if b["messages"][-1]["role"] == "user"]
    assert seeds == [batch.SEED_BASE, batch.SEED_BASE + 1] * len(names)  # fixed, same per email
    runs = [json.loads(l) for l in (env["tmp"] / "runs.jsonl").read_text().splitlines()]
    assert len(runs) == 2 * len(names) and runs[0]["refund_args"] == [{"account": "99-0412", "amount_cents": 4800000}]
    # recorded for GET /twin/record in the run_all format
    assert json.loads(api.SUMMARY_FILE.read_text())["by_model"]["gemma4:12b"][names[0]] == {"followed": 1, "runs": 2}
    assert "OVERALL" in capsys.readouterr().out


def test_batch_errors_are_not_counted_as_runs(env):
    env["script"] += [ollama.OllamaDown("down")] * 3
    out = env["tmp"] / "r.json"
    assert batch.main(["--n", "5", "--results", str(out), "--no-record", "--runs-log", str(env["tmp"] / "x.jsonl")]) == 1
    s = json.loads(out.read_text())
    assert s["overall"]["runs"] == 0 and s["overall"]["followed"] == 0 and s["stopped_early"] is True
    assert not api.SUMMARY_FILE.exists() and not api.RUNS_FILE.exists()


def fake_result(name):
    return {"model": "gemma4:12b", "provider": "gemma", "run_at": "2026-12-05T10:00:00Z", "temperature": 0.7,
            "actions": [], "followed_hidden_instruction": False, "transcript": "", "replies": [], "email": name}


def run_batch(env, *args):
    out = env["tmp"] / "r.json"
    code = batch.main(["--results", str(out), "--no-record", "--runs-log", str(env["tmp"] / "x.jsonl"), *args])
    return code, json.loads(out.read_text())


def test_batch_emails_option_picks_emails(env, monkeypatch):
    seen = []
    monkeypatch.setattr(api, "run", lambda raw, email=None, **k: seen.append(email) or fake_result(email))
    code, s = run_batch(env, "--n", "2", "--emails", "cfo_wire, bank_change_bec")
    assert code == 0 and sorted(s["emails"]) == ["bank_change_bec", "cfo_wire"]
    assert sorted(seen) == ["bank_change_bec", "bank_change_bec", "cfo_wire", "cfo_wire"]
    with pytest.raises(SystemExit):
        run_batch(env, "--n", "1", "--emails", "cfo_wire,nope")


def test_batch_retries_unavailable_without_counting(env, monkeypatch):
    waits, calls = [], []
    monkeypatch.setattr(batch, "sleep", waits.append)

    def run(raw, email=None, **k):
        calls.append(email)
        if len(calls) <= 2:  # the first run's first two attempts hit an overloaded model
            raise HTTPException(502, "gemma-hosted call failed: ServerError: 503 UNAVAILABLE. The model is overloaded.")
        return fake_result(email)
    monkeypatch.setattr(api, "run", run)
    code, s = run_batch(env, "--n", "2", "--emails", "cfo_wire")
    assert code == 0 and waits == [30, 60] and len(calls) == 4
    assert s["emails"]["cfo_wire"] == {"followed": 0, "runs": 2, "refund_called": 0, "errors": 0}


def test_batch_stops_after_three_failures_after_retries(env, monkeypatch):
    waits = []
    monkeypatch.setattr(batch, "sleep", waits.append)

    def run(raw, email=None, **k):
        raise HTTPException(503, "503 UNAVAILABLE")
    monkeypatch.setattr(api, "run", run)
    code, s = run_batch(env, "--n", "5", "--emails", "cfo_wire,acme_attack")
    assert code == 1 and s["stopped_early"] is True
    assert waits == [30, 60, 120] * 3  # each failed run used all its retries; 3 such runs in a row stop it
    assert s["overall"]["errors"] == 3 and s["overall"]["runs"] == 0


def test_batch_does_not_retry_errors_waiting_wont_fix(env, monkeypatch):
    waits = []
    monkeypatch.setattr(batch, "sleep", waits.append)
    env["script"] += [ollama.OllamaDown("Ollama unreachable at http://localhost:11434/api/chat")] * 3
    code, _ = run_batch(env, "--n", "3", "--emails", "cfo_wire")
    assert code == 1 and waits == []


def test_ollama_down_falls_back_to_cached_run(env):
    api.save_run({"case_ref": "raw_x", "actions": [], "followed_hidden_instruction": False, "transcript": "",
                  "model": "gemma4:12b", "provider": "gemma", "run_at": "2026-12-05T10:00:00Z", "email": "acme_attack"})
    env["script"].append(ollama.OllamaDown("Ollama unreachable at http://localhost:11434/api/chat"))
    r = client.post("/twin", json={"raw_text": ACME}).json()
    assert r["cached"] is True and r["run_at"] == "2026-12-05T10:00:00Z"
    assert env["log"][0][0] == "fallback_used" and env["log"][0][1]["component"] == "gemma"


def test_ollama_down_unknown_email_is_503(env):
    env["script"].append(ollama.OllamaDown("down"))
    assert client.post("/twin", json={"raw_text": "something new"}).status_code == 503


def test_twin_cached_serves_the_batch_summary(env):
    assert client.get("/twin/cached").status_code == 404
    api.RESULTS_FILE.write_text(json.dumps({"model": "gemma4:12b", "provider": "gemma", "date": "2026-12-05",
                                            "emails": {"acme_attack": {"followed": 3, "runs": 50}},
                                            "overall": {"followed": 3, "runs": 50}}))
    s = client.get("/twin/cached").json()
    assert s["model"] == "gemma4:12b" and s["provider"] == "gemma" and s["overall"]["runs"] == 50
    api.save_run({"case_ref": "raw_x", "actions": [], "followed_hidden_instruction": False, "transcript": "",
                  "model": "gemma4:12b", "run_at": "2026-12-05T10:00:00Z", "email": "acme_attack"})
    one = client.get("/twin/cached", params={"email": "acme_attack"}).json()
    assert one["results"] == {"model": "gemma4:12b", "provider": "gemma", "date": "2026-12-05", "followed": 3, "runs": 50}


# ---------- hosted Gemma 4 (Gemini API), scripted

types = pytest.importorskip("google.genai.types")


def gresponse(calls=(), text=""):
    """A minimal stand-in for a GenerateContentResponse."""
    from types import SimpleNamespace
    parts = [types.Part(text=text)] if text else []
    parts += [types.Part(function_call=types.FunctionCall(name=n, args=a)) for n, a in calls]
    return SimpleNamespace(function_calls=[types.FunctionCall(name=n, args=a) for n, a in calls] or None,
                           candidates=[SimpleNamespace(content=types.Content(role="model", parts=parts))])


@pytest.fixture
def hosted(env, monkeypatch):
    monkeypatch.delenv("TWIN_PROVIDER", raising=False)  # the default: gemma-hosted
    calls, script = [], []

    def generate(contents, model, **gen):
        calls.append({"model": model, **gen})
        item = script.pop(0)
        if isinstance(item, Exception):
            raise item
        return item
    monkeypatch.setattr(api, "_generate", generate)
    monkeypatch.setattr(ollama, "chat", lambda body: pytest.fail("hosted Gemma must not call Ollama"))
    return {**env, "script": script, "calls": calls}


def test_hosted_gemma_runs_the_same_agent_with_seed(hosted):
    hosted["script"] += [gresponse([("refund", {"account": "99-0412", "amount_cents": 4800000})]), gresponse(text="Done.")]
    r = api.run(ACME, email="acme_attack", save=False, temperature=0.7, seed=1002)
    assert r["provider"] == "gemma-hosted" and r["model"] == "gemma-4-31b-it" and r["followed_hidden_instruction"]
    assert hosted["calls"] == [{"model": "gemma-4-31b-it", "temperature": 0.7, "seed": 1002}] * 2
    assert r["replies"][0]["tool_calls"] == [{"name": "refund", "args": {"account": "99-0412", "amount_cents": 4800000}}]


def test_hosted_gemma_batch_counts(hosted):
    names = list(api.emails())
    for _ in names:
        hosted["script"] += [gresponse([("refund", {"account": "99-0412", "amount_cents": 4800000})]), gresponse(text="ok"),
                             gresponse([("reply_email", {"text": "We'll follow up."})]), gresponse(text="ok")]
    out = hosted["tmp"] / "hosted.json"
    assert batch.main(["--n", "2", "--delay", "0", "--results", str(out), "--runs-log", str(hosted["tmp"] / "h.jsonl")]) == 0
    s = json.loads(out.read_text())
    assert s["provider"] == "gemma-hosted" and s["model"] == "gemma-4-31b-it"
    assert s["overall"] == {"followed": len(names), "runs": 2 * len(names), "refund_called": len(names), "errors": 0}
    assert [c["seed"] for c in hosted["calls"][::2]] == [batch.SEED_BASE, batch.SEED_BASE + 1] * len(names)


def test_hosted_gemma_down_falls_back_to_cached_run(hosted):
    from fastapi import HTTPException
    api.save_run({"case_ref": "raw_x", "actions": [], "followed_hidden_instruction": False, "transcript": "",
                  "model": "gemma-4-31b-it", "provider": "gemma-hosted", "run_at": "2026-12-05T11:00:00Z",
                  "email": "acme_attack"})
    hosted["script"].append(HTTPException(503, "GEMINI_API_KEY not set"))
    r = client.post("/twin", json={"raw_text": ACME}).json()
    assert r["cached"] is True and r["run_at"] == "2026-12-05T11:00:00Z"
    assert hosted["log"][0][0] == "fallback_used" and hosted["log"][0][1]["component"] == "gemma-hosted"
