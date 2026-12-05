"""Customer memory in Cognee. Owner: Anish.

Facts are built by CODE from IBM's public sample accounts-receivable dataset (simulated sample data),
so every number in them comes from the data, never from a model. Cognee stores and recalls them,
one Cognee dataset per customer. cognee is imported lazily: it is slow to import (~8 s) and only
needed when MOCK_CONTEXT=0 and Cognee is configured (LLM_API_KEY + EMBEDDING_API_KEY).
"""
import asyncio
import csv
import os
import re
import threading
from collections import defaultdict
from pathlib import Path

TRAIN_CSV = Path(__file__).resolve().parents[2] / "data" / "ar_train.csv"
RECALL_QUERY = "payment history, lateness, disputes and recent invoices"
TIMEOUT_SECONDS = 45  # first call includes importing cognee


class MemoryUnavailable(Exception):
    """Cognee not configured or failed. The caller falls back to fixture memory."""


def dataset_name(customer_id: str) -> str:
    return "customer_" + re.sub(r"[^a-z0-9]+", "_", customer_id.lower()).strip("_")


def not_configured_reason() -> str | None:
    missing = [k for k in ("LLM_API_KEY", "EMBEDDING_API_KEY") if not os.getenv(k, "").strip()]
    return f"Cognee not configured ({', '.join(missing)} not set)" if missing else None


def _run(coro_fn, timeout=TIMEOUT_SECONDS):
    """Run an async cognee call from sync code, even if an event loop is already running."""
    box = {}

    def target():
        try:
            box["value"] = asyncio.run(asyncio.wait_for(coro_fn(), timeout))
        except BaseException as e:  # noqa: BLE001 - surfaced to the caller below
            box["error"] = e

    t = threading.Thread(target=target, daemon=True)
    t.start()
    t.join(timeout + 5)
    if t.is_alive():
        raise MemoryUnavailable(f"Cognee timed out after {timeout}s")
    if "error" in box:
        raise MemoryUnavailable(f"Cognee failed: {box['error']}")
    return box.get("value")


def _texts(results) -> list[str]:
    """Pull plain strings out of Cognee's result entries (their shape varies by search type)."""
    out: list[str] = []

    def walk(x):
        if x is None:
            return
        if isinstance(x, str):
            if x.strip():
                out.append(x.strip())
            return
        if hasattr(x, "model_dump"):
            x = x.model_dump()
        if isinstance(x, dict):
            for k in ("text", "content", "search_result", "answer", "value"):
                if k in x:
                    walk(x[k])
                    return
            return
        if isinstance(x, (list, tuple)):
            for y in x:
                walk(y)

    walk(results)
    # facts are stored one per line; split chunks back into facts, drop duplicates, keep order
    facts = [line.strip() for t in out for line in t.splitlines() if line.strip()]
    return list(dict.fromkeys(facts))


def recall(customer_id: str, limit: int = 5) -> list[str]:
    reason = not_configured_reason()
    if reason:
        raise MemoryUnavailable(reason)

    async def go():
        import cognee
        from cognee import SearchType
        return await cognee.recall(RECALL_QUERY, query_type=SearchType.CHUNKS,
                                   datasets=[dataset_name(customer_id)], top_k=limit)

    facts = _texts(_run(go))[:limit]
    if not facts:
        raise MemoryUnavailable(f"Cognee has no memory for {customer_id} yet (run python -m server.context.seed)")
    return facts


def remember(customer_id: str, fact: str) -> None:
    reason = not_configured_reason()
    if reason:
        raise MemoryUnavailable(reason)

    async def go():
        import cognee
        return await cognee.remember(fact, dataset_name=dataset_name(customer_id), self_improvement=False)

    _run(go)


# ---------- facts from the dataset (code only)

def load_rows(path: Path = TRAIN_CSV) -> list[dict]:
    with open(path, newline="") as f:
        return list(csv.DictReader(f))


def by_customer(rows: list[dict]) -> dict[str, list[dict]]:
    """customerID -> its invoices, in order of first appearance (dict keeps insertion order)."""
    groups: dict[str, list[dict]] = defaultdict(list)
    for r in rows:
        groups[r["customerID"]].append(r)
    return dict(groups)


def pick_customer(groups: dict[str, list[dict]], target: int = 30, tolerance: int = 3) -> str:
    """The first customer (file order) with target +/- tolerance invoices, else the closest to target."""
    for cid, invs in groups.items():
        if abs(len(invs) - target) <= tolerance:
            return cid
    return min(groups, key=lambda c: abs(len(groups[c]) - target))


def _num(v, default=0.0) -> float:
    try:
        return float(v)
    except (TypeError, ValueError):
        return default


def facts_for(invoices: list[dict], dataset_customer: str) -> list[str]:
    """Short facts with numbers computed here: count, average days late, disputes, last 3 invoices."""
    n = len(invoices)
    late = [_num(i.get("DaysLate")) for i in invoices]
    disputes = sum(1 for i in invoices if str(i.get("Disputed", "")).strip().lower() == "yes")
    tag = f"(IBM sample AR data, customer {dataset_customer})"
    facts = [
        f"{n} past invoices; paid on average {sum(late) / n:.1f} days late; "
        f"{sum(1 for d in late if d > 0)} of {n} paid late {tag}",
        f"{disputes} of {n} invoices disputed {tag}",
    ]
    for i in sorted(invoices, key=lambda r: r.get("InvoiceDate", ""))[-3:]:
        facts.append(f"Invoice {i.get('invoiceNumber')} of {i.get('InvoiceDate')}: "
                     f"${_num(i.get('InvoiceAmount')):,.2f}, settled {i.get('SettledDate')}, "
                     f"{int(_num(i.get('DaysLate')))} days late {tag}")
    return facts


def seed_from_dataset(profiles: dict, path: Path = TRAIN_CSV, store: bool = True) -> dict:
    """Build facts for each of OUR customers from its mapped dataset customer and store them in
    Cognee (one dataset per customer, reset first). Returns {"mapping", "facts", "stored"}."""
    groups = by_customer(load_rows(path))
    mapping, facts = {}, {}
    for cid, prof in profiles.items():
        dc = prof.get("dataset_customer") or pick_customer(groups)
        if dc not in groups:
            raise ValueError(f"dataset customer {dc} (for {cid}) not in {path.name}")
        mapping[cid] = {"dataset_customer": dc, "n_invoices": len(groups[dc]),
                        "auto_picked": not prof.get("dataset_customer")}
        facts[cid] = facts_for(groups[dc], dc)

    stored = False
    if store:
        reason = not_configured_reason()
        if reason:
            raise MemoryUnavailable(reason)

        async def go():
            import cognee
            for cid, fs in facts.items():
                try:  # reset: drop old facts (and anything a test or outcome added) for this customer
                    await cognee.forget(dataset=dataset_name(cid))
                except Exception:  # noqa: BLE001 - first seed: the dataset does not exist yet
                    pass
                await cognee.remember("\n".join(fs), dataset_name=dataset_name(cid), self_improvement=False)

        _run(go, timeout=600)
        stored = True
    return {"mapping": mapping, "facts": facts, "stored": stored}
