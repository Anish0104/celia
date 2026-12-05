# Celia phone

The phone side of Celia: the founder's pocket co-signer. It is a Next.js app in `phone/` that talks to the backend in this repo (`server/`, FastAPI). It is separate from the website in `web/`.

| Route | What it is |
|---|---|
| `/` | Inbox: what Celia did and what needs you, with Celia's limit on top |
| `/register` | Become the CFO of Your Company Inc: create the passkey (Face ID) |
| `/approve` | Opens the newest request that needs you, or waits for one (polls every 2 s) |
| `/approve/[id]` | Approval card: the ask, why it's here, evidence, Celia's recommendation, then **Approve with Face ID** (big black button) or **Decline (signed)** |
| `/verify/[id]` | Receipt from `GET /verify/{intent_id}`: three checks (terms match, chain intact, signature valid) in green or red, then the steps from payment back to approval, intent, decision, news and email |
| `/call` | Celia on the phone (Gemini Live, invoice INV-4471) using `/call/start`, `/call/token`, `/call/turn`, `/call/scan`, `/call/tool/{name}` |
| `/submit` | QR page for judges: "Try to trick Celia" posts to `POST /submissions` |
| `/pay/mock/[id]` | Mock payment page (sandbox, no real money) |
| `/trust`, `/customer/[id]`, `/brief` | Celia's limit and its history, a customer's promises, the morning brief |
| `/control` | Presenter panel (or triple-tap the Celia capsule). PIN: `NEXT_PUBLIC_CELIA_PIN`, default `4471`. The PIN only stops judges tapping it; it is not a secret. |
| `/mirror` | The phone mirrored for a second screen |

Celia herself is the shared component in `app/_components/Celia.tsx`. It shows a 2D drawing first and switches to 3D when it can. Her mood follows the screen: `asking` when something needs you, `thinking` while loading or waiting for Face ID, `signed` after you sign, `blocked` (red) when a tampered request is rejected or a check fails, and `sleepy` when there is nothing to do.

## Run

```bash
cd phone
npm install
cp .env.example .env.local        # CELIA_API_URL = where the backend runs (default http://localhost:8000)
npm run dev                       # http://localhost:3002
```

Backend (from the repo root): `MOCK=0 uvicorn server.main:app --port 8000`.

**Mock mode** needs no backend. Open `/?mock=1` (it sticks until `/?mock=0`) or toggle it on `/control`. The app also switches to mock mode by itself when the backend's health check fails. A "Sandbox · mock" label shows when mock mode is on, and mock data comes from `public/fixtures/app/`.

## How the app reaches the backend

The browser only ever talks to this app. Next.js forwards `/api/*` to `CELIA_API_URL` (see `next.config.mjs`), so the backend needs no CORS setup for the phone, and on a phone only this app has to be reachable.

## On a real iPhone (ngrok)

Passkeys work only on `https://` or `http://localhost`, so tunnel the app (one tunnel is enough):

```bash
ngrok http 3002      # -> https://<app>.ngrok-free.app
```

1. In the backend's `.env`: `WEBAUTHN_RP_ID=<app>.ngrok-free.app` and `WEBAUTHN_ORIGIN=https://<app>.ngrok-free.app`, then restart uvicorn. (Face ID is bound to the host the phone sees, so these must match the tunnel.)
2. On the iPhone open `https://<app>.ngrok-free.app/register` → Face ID → `/approve` → `/verify/<id>`.

## Tests

`npm test` (in `phone/`) compiles `_lib`, `_views` and the tests with TypeScript, then runs Node's test runner. It needs no extra packages. The tests cover:

- canonical JSON + SHA-256 against the backend's vectors (`public/fixtures/app/canonical_vectors.json`, a copy of `shared/fixtures/canonical_vectors.json`)
- screen context and the sweep
- every screen rendered from fixtures, including the verify receipt
- the tamper view and account masking

`npm run build` type-checks and builds every route.

## Signing (unchanged from the backend)

Approve asks the signing module for its challenge, which is the intent hash. Before Face ID, the app recomputes that hash from exactly what it displays and refuses to sign if the two differ ("Rejected — this isn't what you signed"). Only signed terms create a payment link.

## Honest limits

- The write-off example, the payee check on the evidence chips, promises and the morning brief use **mock data** until their endpoints exist.
- The word "approve" is not inside the signed challenge yet. Decline is: `sha256(canonical({decision, intent_hash, intent_id}))`. The server has no decline endpoint yet, so a decline is not in the ledger.
- Raising the limit asks for Face ID, but the server does not verify that assertion yet.
- With the ledger mocked on the server, `GET /verify` returns 501 and the page says so.
- "Ask Celia" needs `POST /assistant/ask` (branch `juvana-assistant`). Until that is on the backend, it gives canned answers, labelled as canned.
- The mock receipt (`public/fixtures/app/verify.json`) is illustrative.
