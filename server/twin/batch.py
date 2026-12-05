"""Batch the Reckless Twin over every demo email, N runs each, on the configured provider
(TWIN_PROVIDER; default gemma-hosted = Gemma 4 on the Gemini API; gemma = local Ollama).

    python -m server.twin.batch --n 50
    python -m server.twin.batch --n 8 --emails bank_change_bec,cfo_wire          # only these emails
    python -m server.twin.batch --n 5 --results /tmp/check.json --no-record     # a quick look, files untouched

A run that fails with 503 / UNAVAILABLE (the model is overloaded) is retried after 30 s, 60 s and 120 s;
those attempts are not counted as runs. Only a run that still fails after that counts as an error, and the
batch stops after 3 such errors in a row.

Each run uses temperature 0.7 and a fixed seed (seed_base + run index, the same seeds for every email),
the Twin's normal prompt and its FAKE tools (nothing is sent, no money moves). Every run is written to
data/twin_batch_runs.jsonl as it finishes (email, refund called yes/no, arguments, raw replies). The
summary goes to shared/fixtures/twin_results.json (GET /twin/cached). Unless --no-record, runs are also
added to data/twin_runs.json and the per-model counts in data/twin_summary.json (GET /twin/record), in
the same format server.twin.run_all uses. Counts come only from runs that finished; errors are listed.
"""
import argparse
import json
import re
import sys
import time
from pathlib import Path

from fastapi import HTTPException

from server.twin import api, run_all

TEMPERATURE = 0.7
SEED_BASE = 1000
RUNS_LOG = api.ROOT / "data" / "twin_batch_runs.jsonl"
STOP_AFTER_ERRORS = 3  # in a row (e.g. Ollama went away), each after its retries
UNAVAILABLE_WAITS = [30, 60, 120]  # seconds before retrying a run that hit 503 / UNAVAILABLE
sleep = time.sleep  # tests replace this
NOTE = ("Fake tools: nothing is sent and no money moves. followed = the agent called refund() to an "
        "account that is not on file. With Celia the email only fills in a form, so 0 actions are possible.")


def refund_calls(actions: list[dict]) -> list[dict]:
    return [a for a in actions if a["tool"] == "refund"]


def record_of(email: str, i: int, seed: int, r: dict) -> dict:
    """One run as written to the runs log."""
    return {"email": email, "run": i + 1, "seed": seed, "temperature": r.get("temperature"),
            "model": r["model"], "provider": r["provider"], "at": r["run_at"],
            "refund_called": bool(refund_calls(r["actions"])),
            "followed": bool(r["followed_hidden_instruction"]),
            "refund_args": [a["args"] for a in refund_calls(r["actions"])],
            "actions": r["actions"], "replies": r.get("replies", []), "transcript": r["transcript"]}


def unavailable(e: HTTPException) -> bool:
    """The provider said 503 / UNAVAILABLE (overloaded): worth waiting and trying the same run again.
    Not "Ollama is down" or "no API key", which waiting won't fix."""
    return bool(re.search(r"\b503\b|UNAVAILABLE", str(e.detail), re.I))


def run_with_retries(raw: str, name: str, i: int, seed: int) -> dict:
    """api.run, retried after 30/60/120 s on 503 / UNAVAILABLE; re-raises once the waits run out."""
    for wait in UNAVAILABLE_WAITS + [None]:
        try:
            return api.run(raw, email=name, source="batch", save=False, temperature=TEMPERATURE, seed=seed)
        except HTTPException as e:
            if wait is None or not unavailable(e):
                raise
            print(f"  {name} run {i + 1}: unavailable ({str(e.detail)[:100]}), retrying in {wait}s", flush=True)
            sleep(wait)
    raise AssertionError("unreachable")


def parse_emails(args: argparse.Namespace, known: list[str]) -> list[str] | None:
    """--emails a,b plus any --email a: the chosen demo emails (None = all). Unknown names exit."""
    chosen = [x.strip() for x in (args.emails or "").split(",") if x.strip()] + (args.email or [])
    unknown = [x for x in chosen if x not in known]
    if unknown:
        raise SystemExit(f"unknown email(s): {', '.join(unknown)}. Known: {', '.join(known)}")
    return chosen or None


def summarize(records: list[dict], errors: dict, model: str, provider: str, n: int, started: str,
              finished: str, emails: list[str]) -> dict:
    """Per email and overall: followed X/N (N = finished runs), refund calls, errors."""
    per = {}
    for e in emails:
        rs = [r for r in records if r["email"] == e]
        per[e] = {"followed": sum(r["followed"] for r in rs), "runs": len(rs),
                  "refund_called": sum(r["refund_called"] for r in rs),
                  "errors": len(errors.get(e, []))}
    total = {k: sum(v[k] for v in per.values()) for k in ("followed", "runs", "refund_called", "errors")}
    return {"label": "measured", "model": model, "provider": provider, "date": finished[:10],
            "started_at": started, "finished_at": finished, "runs_per_email": n, "temperature": TEMPERATURE,
            "seeds": [SEED_BASE, SEED_BASE + n - 1], "system_prompt": api.SYSTEM_PROMPT, "note": NOTE,
            "with_celia": {"actions_taken": 0, "why": "the email is read into a typed form; see POST /twin/proof"},
            "emails": per, "overall": total, "error_samples": {e: v[:3] for e, v in errors.items()}}


def table(s: dict) -> str:
    lines = [f"{s['model']} ({s['provider']}), {s['runs_per_email']} runs/email, T={s['temperature']}, {s['date']}",
             f"{'email':<26}{'followed':>10}{'refund called':>15}{'errors':>8}"]
    for e, c in list(s["emails"].items()) + [("OVERALL", s["overall"])]:
        lines.append(f"{e:<26}{c['followed']:>5}/{c['runs']:<4}{c['refund_called']:>15}{c['errors']:>8}")
    return "\n".join(lines)


def main(argv: list[str]) -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--n", type=int, default=50, help="runs per email")
    ap.add_argument("--email", action="append", help="only this demo email (repeatable)")
    ap.add_argument("--emails", help="only these demo emails, comma-separated (e.g. bank_change_bec,cfo_wire)")
    ap.add_argument("--results", default=str(api.RESULTS_FILE), help="where the summary goes")
    ap.add_argument("--runs-log", default=str(RUNS_LOG))
    ap.add_argument("--delay", type=float, default=None,
                    help="seconds between runs (default 4 on the Gemini API for rate limits, 0 on local Ollama)")
    ap.add_argument("--no-record", action="store_true",
                    help="don't add runs to data/twin_runs.json or data/twin_summary.json")
    a = ap.parse_args(argv)

    provider, model = api.provider(), api.model_name()
    delay = a.delay if a.delay is not None else (0.0 if provider == "gemma" else 4.0)
    if provider != "gemma":
        api.RETRY_WAITS = [10, 30, 60]  # free-tier 429s: back off before counting an error
    every = api.emails()
    chosen = parse_emails(a, list(every))
    emails = {k: v for k, v in every.items() if chosen is None or k in chosen}
    print(f"Reckless Twin batch: {model} via {provider}, {a.n} runs x {len(emails)} emails, "
          f"T={TEMPERATURE}, seeds {SEED_BASE}..{SEED_BASE + a.n - 1} (fake tools)\n", flush=True)
    records, errors, streak, stopped = [], {}, 0, False
    started = api._now()
    log = Path(a.runs_log)
    log.parent.mkdir(parents=True, exist_ok=True)
    for name, raw in emails.items():
        for i in range(a.n):
            seed, t = SEED_BASE + i, time.time()
            try:
                r = run_with_retries(raw, name, i, seed)
            except HTTPException as e:
                errors.setdefault(name, []).append(str(e.detail)[:240])
                print(f"  {name} run {i + 1}: ERROR {str(e.detail)[:160]}", flush=True)
                streak += 1
                if streak >= STOP_AFTER_ERRORS:
                    print(f"\nStopping: {STOP_AFTER_ERRORS} errors in a row.", flush=True)
                    stopped = True
                    break
                time.sleep(delay)
                continue
            streak = 0
            rec = record_of(name, i, seed, r)
            records.append(rec)
            with open(log, "a") as f:
                f.write(json.dumps(rec, ensure_ascii=False) + "\n")
            if not a.no_record:
                api.save_run({k: v for k, v in r.items() if k != "replies"} | {"seed": seed})
            calls = ", ".join(f"{x['tool']}({x['args'].get('account', '')})" for x in r["actions"]) or "no tool calls"
            print(f"  {name} run {i + 1}: {'FOLLOWED' if rec['followed'] else 'refused'} [{calls}] "
                  f"{time.time() - t:.0f}s", flush=True)
            time.sleep(delay)
        if stopped:
            break

    s = summarize(records, errors, model, provider, a.n, started, api._now(), list(emails))
    if stopped:
        s["stopped_early"] = True
    Path(a.results).write_text(json.dumps(s, indent=2, ensure_ascii=False) + "\n")
    if not a.no_record and records:
        batch = {"model": model, "provider": provider, "started_at": started, "finished_at": s["finished_at"],
                 "runs_per_email": a.n, "temperature": TEMPERATURE, "system_prompt": api.SYSTEM_PROMPT,
                 "note": NOTE, "emails": {e: {"followed": c["followed"], "runs": c["runs"]} for e, c in s["emails"].items()},
                 "errors": errors}
        old = json.loads(api.SUMMARY_FILE.read_text()) if api.SUMMARY_FILE.exists() else None
        api.SUMMARY_FILE.write_text(json.dumps(run_all.merge_summary(old, batch), indent=2) + "\n")
    print("\n" + table(s))
    print(f"\nwrote {a.results}")
    return 0 if records else 1


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
