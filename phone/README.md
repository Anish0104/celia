# Celia phone

The phone side of Celia: the founder's pocket co-signer. It is a Next.js app in `phone/` that talks to the backend in this repo (`server/`, FastAPI). It is separate from the website in `web/`.

| Route | What it is |
|---|---|
| `/` | Inbox: what Celia did and what needs you, with Celia's limit on top |
| `/register` | Become the CFO of Your Company Inc: create the passkey (Face ID) |
| `/approve` | Opens the newest request that needs you, or waits for one (polls every 2 s) |
| `/approve/[id]` | Approval card: the ask (dark hero card), why it's here, evidence chips (claimed vs evidence), Celia's recommendation and key question, then **Approve with Face ID** (big black button), **Decline · also signed**, **Ask Celia**. After signing: the signed result, the receipt link, and (presenter only) the tamper test |
| `/verify/[id]` | Receipt from `GET /verify/{intent_id}`: three checks (terms match, chain intact, signature valid) marked Pass / Fail / Waiting, then the steps from payment back to approval, intent, decision, news and email |
| `/call` | Celia on the phone (Gemini Live, invoice INV-4471) using `/call/start`, `/call/token`, `/call/turn`, `/call/scan`, `/call/tool/{name}` |
| `/submit` | QR page for judges: "Try to trick Celia" posts to `POST /submissions` |
| `/pay/mock/[id]` | Mock payment page (sandbox, no real money) |
| `/trust`, `/customer/[id]`, `/brief` | Celia's limit and its history, a customer's promises, the morning brief |
| `/control` | Presenter panel (or triple-tap the Celia capsule). PIN: `NEXT_PUBLIC_CELIA_PIN`, default `4471`. The PIN only stops judges tapping it; it is not a secret. |
| `/mirror` | The phone mirrored for a second screen |

## Design

The look follows the Celia phone design: white page, ink text, hairlines, tabular numbers, Figtree (300–700, `next/font/google`), one lime accent (`--celia`), one dark "metal" hero card per screen, green and red only for status, always with words.

- `app/app.css` is the design system CSS, kept verbatim. `app/screens.css` adds only layout (the 430px column, fixed capsule and SANDBOX tag, panel, alert, result boxes) and turns every animation off under `prefers-reduced-motion`.
- Shared components, one per file, in `app/_ui/`: `Celia`, `Capsule`, `Sweep`, `WhatISeePanel`, `MarginNote` (+ `NoteSlot`), `HeroCard`, `EvidenceChip`, `Ticker`, `Pill`, `Button`, `SectionHeader`, `Row`, `SandboxTag`, plus `Icons` (inline 1.5px stroke SVGs). Screens in `app/_views/views.tsx` only compose these.
- Celia is built from DOM (`.cel`). Her mood only switches a class: `m-idle`, `m-think` (reading, waiting for Face ID), `m-ask` (needs you, alert, promotion), `m-block` (tamper rejected), `m-boss` (signed, brief, submit, CFO registered).
- The assistant: tap the capsule → a lime sweep reads the screen in 700 ms → "What I see" lists every item with its source → ask, or tap a chip → Celia's note appears right under the item it is about, which gets highlighted. "Just approve it" is refused ("Only you can sign. The button's right here.") and the Approve button pulses. Hold the capsule to talk; triple-tap opens Control.

## Run

```bash
cd phone
npm install
cp .env.example .env.local        # CELIA_API_URL = where the backend runs (default http://localhost:8000)
npm run dev                       # http://localhost:3002
```

Backend (from the repo root): `MOCK=0 uvicorn server.main:app --port 8000`.

**Mock mode** needs no backend. Open `/?mock=1` (it sticks until `/?mock=0`) or toggle it on `/control`. The app also switches to mock mode by itself when the backend's health check fails. The SANDBOX tag (bottom left, every screen) reads "SANDBOX · MOCK" when mock mode is on, and mock data comes from `public/fixtures/app/`.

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
- every screen rendered from fixtures (inbox, alert, approval card, register, trust, customer, brief, receipt)
- Celia's mood and line on the approval card for every state (default, reading, note, refused, waiting for Face ID, signed, tamper)
- the 5 evidence chips, the tamper view and account masking

`npm run build` type-checks and builds every route.

## Signing (unchanged from the backend)

Approve asks the signing module for its challenge, which is the intent hash. Before Face ID, the app recomputes that hash from exactly what it displays and refuses to sign if the two differ ("Rejected — this isn't what you signed"). Only signed terms create a payment link.

## Honest limits

- The write-off example, the payee check on the evidence chips, promises and the morning brief use **mock data** until their endpoints exist.
- The word "approve" is not inside the signed challenge yet. Decline is: `sha256(canonical({decision, intent_hash, intent_id}))`. The server has no decline endpoint yet, so a decline is not in the ledger.
- Raising the limit asks for Face ID, but the server does not verify that assertion yet.
- With the ledger mocked on the server, `GET /verify` returns 501 and the page says so.
- "Ask Celia" needs `POST /assistant/ask` (branch `juvana-assistant`). Until that is on the backend: in mock mode it answers from the demo's canned answers; against a real backend it still refuses "approve it" (that check is code) and otherwise says it can't answer yet, labelled "Offline". It never shows the demo's answers about a real request.
- The fine print says "the terms you see are what you sign" rather than "the decision is part of the signature", because Approve signs the terms only (see above).
- In mock mode, Face ID is simulated: a 1.2 s pause, then the signed result.
- The mock receipt (`public/fixtures/app/verify.json`) is illustrative.
