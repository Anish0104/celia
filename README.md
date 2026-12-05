# Moneyverse

A safety layer between a finance AI agent and the money. Every money decision passes through 7 checkpoints:
quarantined reader → 1,000-future simulation → hard rules → earned trust limit → passkey signature → payment link → learning loop,
with every step written to a hash-chained ledger.

Built at the tokens& Agentic Finance Hack (NYC, Dec 5 2026) by Anish, Navneet and Juvana.

**Coding agents: read `AGENTS.md` first.** Contracts: `docs/CONTRACTS.md`. Per-person briefs: `docs/agents/`.

## Run it (everything mocked)

```bash
python3.12 -m venv .venv      # any Python 3.10–3.13 works && source .venv/bin/activate
pip install -r requirements.txt            # plus requirements/<you>.txt for your modules
cp .env.example .env                       # MOCK=1 by default
uvicorn server.main:app --reload --port 8000
# open http://localhost:8000/docs  (every endpoint returns its fixture)
pytest -q                                  # all mock tests should pass
```

Frontend:

```bash
cd web
npm install
cp .env.local.example .env.local           # NEXT_PUBLIC_MOCK=1 reads web/public/fixtures
npm run dev                                # http://localhost:3000
```

Switch one module to real code: `MOCK_DECISION=0 uvicorn server.main:app --reload`.
`GET /health` shows which modules are mocked.

## Branches

- `main`: only Anish merges here. It must always run.
- `anish`, `navneet`, `juvana`: each person pushes only to their own branch.
- Pull main into your branch often: `git pull origin main`.

## Ownership

| Folder | Owner |
|---|---|
| `server/signing`, `policy`, `payments`, `context`, `twin`, `server/main.py`, `web/` | Anish |
| `server/decision`, `ledger`, `attack_eval` | Navneet |
| `server/reader`, `trust`, `learning`, `backtest`, `data/` | Juvana |
| `shared/` | all three (locked after kickoff) |
