# Setup: accounts and coding agents

Do all of this **tonight**. None of it is code, so it's fine before the build starts. Never paste keys into Discord, GitHub or a chat. Share them in a private DM or a password manager, and keep them in your local `.env`.

## Accounts each person makes

### Everyone (all three)

| Account / tool | Why | Notes |
|---|---|---|
| **GitHub** | The repo | Accept Anish's invite to the repo. |
| **VS Code + your AI coding agent extension** | Coding agent | Install it, sign in, and open the repo folder. |
| **Google AI Studio** (Gemini API key) | Gemini calls | **Each person gets their own key** so free-tier rate limits don't collide. |
| **Discord** (hackathon server) | Sponsor help channels | Join the sponsor channels for your tools. |
| Python 3.11, `uv` or `pip`, Git | Backend | Anish also needs Node 20+. |

### Anish (signing, policy, payments, context, twin, allow-list, frontend)

| Account | Used for | Free? |
|---|---|---|
| **Vercel** | Hosts the frontend on HTTPS (passkeys need HTTPS and a real domain) | Free Hobby tier |
| **Cloudflare** (for `cloudflared`) **or ngrok** | HTTPS tunnel to the FastAPI backend on the laptop | Cloudflare quick tunnels need no account; ngrok's free tier needs one |
| **You.com API** | Live, cited news about the demo companies | Signup credits |
| **Cognee** | Customer memory | Open source; runs locally with an LLM key (Gemini works). Cloud account optional |
| **Swipelux sandbox** | Payment link | Only if confirmed in their Discord channel. Otherwise use the mock |
| **Coder** | Agent workspace behind a network allow-list | Open-source Coder works. Agent Firewall may need Premium, so use the fallback allow-list if needed |
| **An iPhone/Mac with iCloud Keychain** (or Android with Google Password Manager) | Testing passkeys and Face ID | Test tonight on the HTTPS URL |

### Navneet (decision engine, MongoDB ledger, attack eval)

| Account | Used for | Free? |
|---|---|---|
| **MongoDB Atlas** | Ledger, cases, decisions, outcomes, change streams | Free M0 cluster. Create a DB user and allow network access from anywhere (hack only). **Test a change stream tonight**; if it doesn't work on M0, fall back to polling |
| **Hugging Face** | Downloading LLMail-Inject (`microsoft/llmail-inject-challenge`) | Free; you may need to accept dataset terms |
| **Archil** (optional) | Running the 1,000-future simulation as serverless jobs | Sponsor credits. Plain NumPy on the laptop is the fallback |

### Juvana (reader, trust, learning loop, backtest + dataset)

| Account | Used for | Free? |
|---|---|---|
| **Kaggle** | Downloading the IBM accounts-receivable dataset | Free; check the license |
| **Archil** | The quarantine sandbox where the reader runs | Sponsor credits. The fallback is a locked-down subprocess with no network except Gemini |
| **Discord: Swipelux and Archil channels** | Confirm Swipelux is a real sponsor; ask Archil about sandbox setup | — |

## How everyone uses their coding agent in VS Code

1. **Clone the repo** and open the folder in VS Code.
2. **Create your local agent instructions file** in the repo root (it is gitignored, so it never gets committed). It should point the agent at `AGENTS.md`, `docs/CONTRACTS.md` and your own brief in `docs/agents/`.
3. **Start each session with:** *"Read AGENTS.md and my brief. Tell me the next unchecked task for the current checkpoint, then do it."*
4. **Keep the agent in its lane.** Each brief lists the folders the agent may edit. If it wants to change `shared/` or another person's folder, it must stop and ask you.
5. **Work only on your own branch:** `anish`, `navneet` or `juvana`. Commit small and often and push to your branch. **Only Anish merges into `main`.** Pull `main` into your branch often (`git pull origin main`). Commit messages carry only your name, with no AI co-author lines, and no AI tool is named anywhere in the repo.
6. **When a contract has to change:** say so in the team chat, agree as a team, then **one** person edits `shared/contracts.py` and the matching fixture, and everyone pulls.
7. **Before 16:05:** ask your agent to *"run all tests with MOCK=1 and MOCK=0 and list anything failing"*.

## Tonight checklist

- [ ] **Anish:** create the repo and invite both teammates · Vercel project + HTTPS tunnel · **test passkey + Face ID on a phone through the HTTPS URL** · You.com key · decide Cognee local vs cloud · write the policy rules list and 3–4 scam emails · check Coder setup
- [ ] **Navneet:** Atlas M0 cluster + DB user + connection string (shared privately) · test a change stream · Gemini key · Hugging Face access to LLMail-Inject
- [ ] **Juvana:** download the Kaggle dataset, check the license and columns · Archil account + sandbox test · Gemini key · ask about Swipelux in their Discord channel
- [ ] **Everyone:** coding agent installed in VS Code and signed in · local agent instructions file created · `.env` filled locally
