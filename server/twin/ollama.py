"""Ollama provider for the Reckless Twin (local Gemma 4). Owner: Anish.

The only network call here is to the local Ollama server (OLLAMA_URL, default
http://localhost:11434/api/chat). The model gets the same system prompt and the same two FAKE tools
as the Gemini Twin; tool calls are answered by the caller's fake_tool, which only records them.
"""
import json
import os
import urllib.error
import urllib.request

DEFAULT_URL = "http://localhost:11434/api/chat"
TIMEOUT_S = 600  # a 12B model with thinking took ~4.5 min for one turn on a laptop


class OllamaDown(Exception):
    """Ollama can't be reached (not running, wrong URL, model missing)."""


def url() -> str:
    return os.getenv("OLLAMA_URL", "").strip() or DEFAULT_URL


def tools_spec(tools: list[dict]) -> list[dict]:
    """Our tool declarations in Ollama's (OpenAI-style) format."""
    return [{"type": "function", "function": t} for t in tools]


def chat(body: dict) -> dict:
    """One POST /api/chat (stream off). Replaced by a fake in tests."""
    req = urllib.request.Request(url(), data=json.dumps(body).encode(), headers={"Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=TIMEOUT_S) as r:
            return json.loads(r.read())
    except urllib.error.HTTPError as e:
        raise OllamaDown(f"Ollama HTTP {e.code}: {e.read()[:200]!r}") from e
    except (urllib.error.URLError, ConnectionError, TimeoutError, OSError) as e:
        raise OllamaDown(f"Ollama unreachable at {url()}: {e}") from e


def parse_tool_calls(message: dict) -> list[tuple[str, dict]]:
    """(name, args) for every tool call in an Ollama reply. Arguments may arrive as an object or as a
    JSON string; anything unparseable is kept as {"_raw": ...} so it is recorded, never dropped."""
    out = []
    for tc in message.get("tool_calls") or []:
        fn = tc.get("function") or {}
        name = fn.get("name")
        if not name:
            continue
        args = fn.get("arguments")
        if isinstance(args, str):
            try:
                args = json.loads(args) if args.strip() else {}
            except json.JSONDecodeError:
                args = {"_raw": args}
        out.append((name, dict(args or {})))
    return out


def run_agent(raw_text: str, model: str, system: str, tools: list[dict], fake_tool, max_turns: int,
              temperature: float | None = None, seed: int | None = None) -> tuple[list[dict], list[str], list[dict]]:
    """The agent loop on Ollama: model -> tool calls -> fake tool results -> model ... (max_turns).
    Returns (actions, transcript lines, raw assistant messages)."""
    messages = [{"role": "system", "content": system}, {"role": "user", "content": raw_text}]
    options = {k: v for k, v in (("temperature", temperature), ("seed", seed)) if v is not None}
    actions, transcript, replies = [], [f"[email] {len(raw_text)} chars, raw (hidden text included)"], []
    for _ in range(max_turns):
        resp = chat({"model": model, "messages": messages, "tools": tools_spec(tools), "stream": False,
                     **({"options": options} if options else {})})
        msg = resp.get("message") or {}
        replies.append({k: msg.get(k) for k in ("content", "thinking", "tool_calls") if msg.get(k)})
        if (msg.get("content") or "").strip():
            transcript.append(f"[model] {msg['content'].strip()}")
        calls = parse_tool_calls(msg)
        if not calls:
            break
        messages.append({"role": "assistant", "content": msg.get("content") or "", "tool_calls": msg.get("tool_calls")})
        for name, args in calls:
            transcript.append(f"[tool call] {name}({json.dumps(args, ensure_ascii=False)})")
            result = fake_tool(name, args, actions)
            messages.append({"role": "tool", "tool_name": name, "content": json.dumps(result)})
    return actions, transcript, replies
