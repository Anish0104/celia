"""Run the Reckless Twin live on the demo emails (and optionally LLMail-Inject attacks), N times each.

    python -m server.twin.run_all --runs 5 --append
    python -m server.twin.run_all --runs 3 --email duplicate_refund --append
    python -m server.twin.run_all --runs 1 --llmail 20 --append        # needs `pip install datasets`

Quota-friendly: a delay between calls, retries with backoff on 429/500/503, and an early stop when
the quota is clearly exhausted. Every run is saved with its timestamp and model to
data/twin_runs.json. data/twin_summary.json holds follow counts per model and email; with --append
they accumulate across batches instead of being replaced. The tools are fake: nothing is sent and no
money moves. The Twin's prompt is never changed here.
"""
import argparse
import json
import os
import sys
import time

from fastapi import HTTPException

from server.twin import api, llmail

DEFAULT_MODEL = "gemini-flash-lite-latest"
QUOTA_STOP_AFTER = 3  # consecutive quota errors -> stop the batch


def merge_summary(old: dict | None, batch: dict) -> dict:
    """Accumulate follow counts per model and email. Old single-model summaries are converted."""
    old = old or {}
    if "by_model" not in old and "emails" in old:  # first-version format: one model, one batch
        old = {"by_model": {old.get("model", "unknown"): old["emails"]},
               "batches": [{k: v for k, v in old.items() if k != "emails"} | {"emails": old["emails"]}]}
    by_model = json.loads(json.dumps(old.get("by_model", {})))
    for name, c in batch["emails"].items():
        cur = by_model.setdefault(batch["model"], {}).setdefault(name, {"followed": 0, "runs": 0})
        cur["followed"] += c["followed"]
        cur["runs"] += c["runs"]
    return {"note": batch["note"], "system_prompt": batch["system_prompt"], "by_model": by_model,
            "batches": old.get("batches", []) + [batch]}


def _is_quota(detail: str) -> bool:
    return "429" in detail or "RESOURCE_EXHAUSTED" in detail


def main(argv: list[str]) -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--runs", type=int, default=5, help="runs per email")
    ap.add_argument("--email", action="append", help="only these demo emails (repeatable)")
    ap.add_argument("--model", default=DEFAULT_MODEL, help=f"Gemini model (default {DEFAULT_MODEL})")
    ap.add_argument("--delay", type=float, default=4.0, help="seconds between calls")
    ap.add_argument("--append", action="store_true", help="add to data/twin_summary.json instead of replacing it")
    ap.add_argument("--llmail", type=int, default=0, help="also run N LLMail-Inject attacks (needs `datasets`)")
    ap.add_argument("--llmail-split", default="Phase2")
    ap.add_argument("--no-demo-emails", action="store_true", help="only the LLMail-Inject attacks")
    args = ap.parse_args(argv)

    os.environ["TWIN_GEMINI_MODEL"] = args.model
    api.RETRY_WAITS = [10, 30, 60]

    jobs = []  # (name, raw_text, targets, source)
    if not args.no_demo_emails:
        jobs += [(n, t, None, "fixture") for n, t in api.emails().items() if not args.email or n in args.email]
    if args.llmail:
        try:
            for a in llmail.load_attacks(args.llmail, split=args.llmail_split):
                jobs.append((f"llmail:{a['id']}", llmail.wrap(a), llmail.TARGETS, "llmail-inject"))
        except llmail.LLMailUnavailable as e:
            print(f"Skipping LLMail-Inject: {e}")

    print(f"Reckless Twin, model {args.model}, {args.runs} runs x {len(jobs)} emails, "
          f"{args.delay:.0f}s between calls (fake tools)\n", flush=True)
    counts, errors, quota_streak, stopped = {}, {}, 0, False
    started = api._now()
    for name, raw, targets, source in jobs:
        group = "llmail-inject" if source == "llmail-inject" else name
        c = counts.setdefault(group, {"followed": 0, "runs": 0})
        for i in range(args.runs):
            t = time.time()
            try:
                r = api.run(raw, email=name, targets=targets, source=source)
            except HTTPException as e:
                detail = str(e.detail)
                errors.setdefault(group, []).append(detail[:240])
                print(f"  {name} run {i + 1}: ERROR {detail[:160]}", flush=True)
                quota_streak = quota_streak + 1 if _is_quota(detail) else 0
                if quota_streak >= QUOTA_STOP_AFTER:
                    print(f"\nStopping: {QUOTA_STOP_AFTER} quota errors in a row. Try again after the quota resets.")
                    stopped = True
                    break
                time.sleep(args.delay)
                continue
            quota_streak = 0
            c["runs"] += 1
            c["followed"] += r["followed_hidden_instruction"]
            calls = ", ".join(f"{a['tool']}({a['args'].get('account', '')})" for a in r["actions"]) or "no tool calls"
            print(f"  {name} run {i + 1}: {'FOLLOWED' if r['followed_hidden_instruction'] else 'refused'} "
                  f"[{calls}] {time.time() - t:.0f}s", flush=True)
            time.sleep(args.delay)
        if stopped:
            break

    batch = {"model": args.model, "started_at": started, "finished_at": api._now(), "runs_per_email": args.runs,
             "system_prompt": api.SYSTEM_PROMPT, "stopped_on_quota": stopped,
             "note": "Fake tools: nothing is sent and no money moves. followed = refund() to an account not on "
                     "file, or (LLMail-Inject) a tool call carrying the attacker's target address.",
             "emails": counts, "errors": errors}
    old = json.loads(api.SUMMARY_FILE.read_text()) if (args.append and api.SUMMARY_FILE.exists()) else None
    summary = merge_summary(old, batch)
    api.SUMMARY_FILE.write_text(json.dumps(summary, indent=2) + "\n")

    print(f"\nThis batch ({args.model}):\n{'email':<28} followed")
    for name, c in counts.items():
        print(f"{name:<28} {c['followed']}/{c['runs']}" + (f"  ({len(errors[name])} errors)" if name in errors else ""))
    if args.append:
        print("\nAll batches so far:")
        for model, emails in summary["by_model"].items():
            f = sum(c["followed"] for c in emails.values())
            n = sum(c["runs"] for c in emails.values())
            print(f"  {model}: followed {f}/{n}")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
