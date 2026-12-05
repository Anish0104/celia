"""Seed Cognee with per-customer facts from IBM's public sample AR data (simulated sample data).

    python -m server.context.seed               # data/ar_train.csv, store in Cognee
    python -m server.context.seed --dry-run     # only print the mapping and the facts
"""
import json
import sys

from server.context import api, memory


def main(argv: list[str]) -> int:
    dry = "--dry-run" in argv
    paths = [a for a in argv if not a.startswith("--")]
    path = paths[0] if paths else memory.TRAIN_CSV
    try:
        result = api.seed_from_dataset(path, store=not dry)
    except FileNotFoundError:
        print(f"{path} not found. Run Juvana's split first: python notebooks/data_split.py")
        return 1
    except memory.MemoryUnavailable as e:
        print(f"Cognee: {e}. Showing the facts without storing them:")
        result = api.seed_from_dataset(path, store=False)
    print(json.dumps(result, indent=2))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
