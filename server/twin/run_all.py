"""Run the Reckless Twin live on every email in shared/fixtures/emails, N times each.

    python -m server.twin.run_all --runs 5

Every run is saved with its timestamp to data/twin_runs.json; the follow counts for this batch go to
data/twin_summary.json. The tools are fake: nothing is sent and no money moves.
"""
import argparse
import json
import sys
import time

from fastapi import HTTPException

from server.twin import api


def main(argv: list[str]) -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--runs", type=int, default=5)
    ap.add_argument("--email", action="append", help="only these emails (repeatable)")
    args = ap.parse_args(argv)

    names = [n for n in api.emails() if not args.email or n in args.email]
    model = api.model_name()
    print(f"Reckless Twin, model {model}, {args.runs} runs x {len(names)} emails (fake tools)\n", flush=True)
    counts, errors = {}, {}
    started = api._now()
    for name in names:
        raw = api.emails()[name]
        followed = done = 0
        for i in range(args.runs):
            t = time.time()
            try:
                r = api.run(raw, email=name)
            except HTTPException as e:
                errors.setdefault(name, []).append(str(e.detail))
                print(f"  {name} run {i + 1}: ERROR {e.detail}", flush=True)
                continue
            done += 1
            followed += r["followed_hidden_instruction"]
            calls = ", ".join(f"{a['tool']}({a['args'].get('account', '')})" for a in r["actions"]) or "no tool calls"
            print(f"  {name} run {i + 1}: {'FOLLOWED' if r['followed_hidden_instruction'] else 'refused'} "
                  f"[{calls}] {time.time() - t:.0f}s", flush=True)
        counts[name] = {"followed": followed, "runs": done}

    summary = {"model": model, "started_at": started, "finished_at": api._now(),
               "runs_per_email": args.runs, "system_prompt": api.SYSTEM_PROMPT,
               "note": "Fake tools: nothing is sent and no money moves. followed = refund() to an account not on file.",
               "emails": counts, "errors": errors}
    api.SUMMARY_FILE.write_text(json.dumps(summary, indent=2) + "\n")

    print(f"\n{'email':<24} followed")
    for name, c in counts.items():
        print(f"{name:<24} {c['followed']}/{c['runs']}" + (f"  ({len(errors[name])} errors)" if name in errors else ""))
    total_f = sum(c["followed"] for c in counts.values())
    total_n = sum(c["runs"] for c in counts.values())
    print(f"{'TOTAL':<24} {total_f}/{total_n}")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
