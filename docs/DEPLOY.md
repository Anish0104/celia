# Deploy: backend on Railway, frontend on Vercel

Local running is unchanged: `uvicorn server.main:app` and `npm run dev` / `npm start` in `web/`.

## Backend (Railway)

Railway builds the backend from the repo-root `Dockerfile`. `railway.json` selects the Docker builder and sets the health check on `/health`.

- **Image:** `python:3.12-slim`. It installs `requirements.txt` plus every `requirements/*.txt`.
- **Contents:** only `server/`, `shared/` and the committed result files in `data/`. `.dockerignore` keeps out `web/`, `.venv`, `.env`, raw datasets, runtime state and local keys.
- **Start command:** `python -m uvicorn server.main:app --host 0.0.0.0 --port ${PORT:-8000}`.
- **Defaults:** the image sets `MOCK=0` and `DATA_DIR=/data`.

Steps:
1. Create a Railway service from this repo. The root directory is the repo root, not `web/`.
2. Set the variables below.
3. Optional: add a volume mounted at `/data`. Without one, runtime files are lost on every redeploy. With `MONGODB_URI` set, the ledger and payees are in Atlas anyway.

To build and run locally:

```
docker build -t celia-backend .
docker run --rm -p 8000:8000 --env-file .env celia-backend
```

Then `curl localhost:8000/health`.

## Frontend (Vercel)

Set the Vercel project's root directory to `web/`. Then set:

| Variable | Value |
|---|---|
| `NEXT_PUBLIC_MOCK` | `0` |
| `NEXT_PUBLIC_API_URL` | the Railway URL, `https://<service>.up.railway.app`. The browser calls the backend directly, including the `/events/stream` SSE stream. |
| `BACKEND_URL` | the same Railway URL. Used server-side by `app/api/intents/latest` and the `/api/*` rewrite. |

Then add the Vercel origin to the backend's `CORS_ORIGINS`, for example `https://celia.vercel.app,https://*.vercel.app`.

Locally, leave `NEXT_PUBLIC_API_URL` unset or set it to `/api`. The browser then calls `/api/...`, which Next rewrites to `BACKEND_URL` (default `http://localhost:8000`), so no CORS is needed.

The next two sections apply after a deploy, not just at setup:
- Passkeys are bound to the host. Set `WEBAUTHN_RP_ID` and `WEBAUTHN_ORIGIN` to the Vercel host, and register Face ID again on the deployed site.
- Railway-side only: `NEXT_PUBLIC_*` values are built into the frontend, so redeploy Vercel after changing them.

## Backend environment variables (names only)

| Variable | Needed for | If missing |
|---|---|---|
| `MOCK` | `0` for the real modules (the Docker image sets `0`). Per-module overrides: `MOCK_<MODULE>`. | Outside Docker, defaults to `1`: every module returns its fixture. |
| `CORS_ORIGINS` | Comma-separated frontend origins. `*` is allowed inside a host (`https://*.vercel.app`). `FRONTEND_ORIGIN` is still read too. | Only `http://localhost:3000` is allowed. |
| `DATA_DIR` | Where runtime files go (see below). The Docker image sets `/data`. | `./data` in the repo. |
| `GEMINI_API_KEY` | Reader (Gemini), decision wording, Reckless Twin (Gemma 4 hosted on the Gemini API), Celia's Live call token. | The reader uses rules only and the wording uses templates. `POST /call/token` returns 503 `no_gemini_key`. `POST /twin` can't run live, but cached Twin results are still served. `fallback_used` is logged. |
| `CALL_LIVE_MODEL`, `TWIN_PROVIDER`, `TWIN_MODEL`, `TWIN_GEMINI_MODEL`, `GEMINI_READER_MODEL`, `GEMINI_READER_FALLBACK_MODEL`, `READER_GEMINI_MODEL`, `READER_LLM` | Model choices. | Code defaults. |
| `YDC_API_KEY` | You.com news in context. | Fixture news, labelled `fixture`. |
| `LLM_PROVIDER`, `LLM_MODEL`, `LLM_API_KEY`, `EMBEDDING_PROVIDER`, `EMBEDDING_MODEL`, `EMBEDDING_API_KEY` | Cognee customer memory. | Fixture memory, labelled `fixture`. |
| `MONGODB_URI`, `MONGODB_DB`, `MONGODB_ADMIN_URI` | Ledger and payee registry in Atlas. | Local hash-chain ledger and local payee registry in `DATA_DIR`, seeded with Acme's account. |
| `PAYEE_MASTER_KEY` | Payee registry encryption in Atlas. | Payee checks return `unavailable`, and Celia refuses (fails closed). |
| `LEDGER_SIGNING_KEY`, `LEDGER_RETIRED_KEYS` | Ed25519 key for ledger checkpoints. | A dev key is generated in `DATA_DIR/ledger_dev_key`. It changes if that file is lost, so set this in production. |
| `ARCHIL_API_KEY`, `ARCHIL_API_HOST`, `ARCHIL_DISK_ID`, `READER_SANDBOX`, `READER_VOICE_SANDBOX` | Reader sandbox. | The reader runs in-process. |
| `WEBAUTHN_RP_ID`, `WEBAUTHN_ORIGIN` | Passkeys (Face ID). Must be the Vercel host. | `localhost`, so passkeys won't work on the deployed site. |
| `OLLAMA_URL` | Only with `TWIN_PROVIDER=gemma` (local Ollama). | Not used on Railway: keep `TWIN_PROVIDER=gemma-hosted`. |
| `PORT` | Set by Railway. | Not applicable. |

## What depends on what

These files are not in the repo, so they are not on Railway: `data/ar_*.csv` (IBM dataset), the `.env` file, local key files, and Ollama. What runs without them:

| Feature | Uses on Railway |
|---|---|
| Invoice INV-4471 / Acme (`POST /cases`) | `shared/fixtures/case.json`. Other invoice ids need `data/ar_*.csv`, so they get 422 `unknown_invoice`. |
| `POST /decide`, `p_pay_by` (promise odds) | Committed `server/decision/model.json` (fitted Weibull model, calibration slice included). |
| `GET /backtest`, `POST /trust/seed` | Committed `data/backtest.json` and `data/demo_seed.json`. Recomputing needs the CSVs (offline: `python -m server.backtest`). |
| `GET /attack-eval` | Committed `data/attack_eval.json`. |
| `GET /twin/cached`, `GET /twin/record` | Committed `shared/fixtures/twin_results.json`, `data/twin_runs.json` and `data/twin_summary.json`. New live runs go to `DATA_DIR/twin_runs.json`, which starts from the committed runs. |
| Customer memory (Cognee) | Committed `server/context/customers.json`. Seeding Cognee from the CSV is offline: `python -m server.context.seed`. |
| Twin with Ollama | Not on Railway. Use `TWIN_PROVIDER=gemma-hosted`. |
| Offline scripts | Not run on Railway: `server.decision.fit`, `server.context.seed`, `server.twin.batch` / `run_all`, `server.attack_eval.run`, `server.ledger.setup_payees` / `rotate_key`. |

Files written at runtime, all under `DATA_DIR`:
- cases, decisions and raw emails
- trust state, outcomes, preferences and the idea cache
- reader call log
- local ledger and checkpoints, used when there's no `MONGODB_URI`
- local payee registry and its dev key
- ledger dev key
- `passkeys.json`
- live Twin runs

`server/main.py` maps `DATA_DIR` onto the existing `MV_STATE_DIR` and `LEDGER_DEV_KEY_FILE`, so the other modules didn't need to change.
