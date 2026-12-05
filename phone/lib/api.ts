// All API calls go through here. With NEXT_PUBLIC_MOCK=1 they read public/fixtures/*.json.
export const MOCK = process.env.NEXT_PUBLIC_MOCK === "1"; // the real backend unless NEXT_PUBLIC_MOCK=1
const BASE = process.env.NEXT_PUBLIC_API_URL || "/api"; // /api is forwarded to the backend (next.config.mjs)

const FIXTURE: Record<string, string> = {
  "GET /cases": "case", "POST /cases": "case", "POST /context/enrich": "case", "POST /decide": "decision", "GET /trust": "trust", "POST /trust/promotion/approve": "trust",
  "POST /intents": "intent", "GET /intents/latest": "intent", "GET /intents": "intent", "POST /sign": "intent_signed", "POST /tamper-test": "tamper",
  "POST /pay": "payment", "POST /settle": "outcome", "POST /twin": "twin", "GET /ledger": "ledger", "POST /ledger/tamper": "ledger_tampered",
  "GET /backtest": "backtest", "GET /attack-eval": "attack_eval", "POST /outcomes": "outcome",
};

function fixtureFor(method: string, path: string): string | undefined {
  const keys = Object.keys(FIXTURE).sort((a, b) => b.length - a.length);
  for (const k of keys) {
    const [m, p] = k.split(" ");
    if (m === method && (path === p || path.startsWith(p + "/") || path.endsWith(p))) return FIXTURE[k];
  }
  return undefined;
}

export class ApiError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

export async function api<T = any>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  const method = init.method || "GET";
  if (MOCK) {
    const name = fixtureFor(method, path);
    if (!name) throw new Error(`No fixture for ${method} ${path}`);
    const r = await fetch(`/fixtures/${name}.json`);
    return r.json();
  }
  const headers: Record<string, string> = { "ngrok-skip-browser-warning": "true" }; // skip ngrok's HTML interstitial
  if (init.body) headers["Content-Type"] = "application/json";
  const r = await fetch(`${BASE}${path}`, {
    method,
    headers,
    body: init.body ? JSON.stringify(init.body) : undefined,
  });
  if (!r.ok) {
    let detail = "";
    try { const j = await r.json(); detail = typeof j.detail === "string" ? j.detail : JSON.stringify(j.detail ?? j); } catch {}
    throw new ApiError(r.status, `${method} ${path} -> ${r.status}${detail ? `: ${detail}` : ""}`);
  }
  return r.json();
}

/** multipart POST (e.g. a check image to /call/scan); real backend only */
export async function apiForm<T = any>(path: string, form: FormData): Promise<T> {
  const r = await fetch(`${BASE}${path}`, { method: "POST", body: form, headers: { "ngrok-skip-browser-warning": "true" } });
  if (!r.ok) {
    let detail = "";
    try { const j = await r.json(); detail = JSON.stringify(j.detail ?? j); } catch {}
    throw new ApiError(r.status, `POST ${path} -> ${r.status}${detail ? `: ${detail}` : ""}`);
  }
  return r.json();
}

/** Server-sent events (GET /events/stream); null in fixture mode */
export const eventsUrl = () => (MOCK ? null : `${BASE}/events/stream`);

export const usd = (cents: number) =>
  (cents / 100).toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });
