// All API calls go through here. With NEXT_PUBLIC_MOCK=1 they read web/public/fixtures/*.json.
export const MOCK = process.env.NEXT_PUBLIC_MOCK !== "0";
// NEXT_PUBLIC_API_URL: the backend's full https URL when deployed (Vercel -> Railway). Unset: "/api", which
// next.config.mjs rewrites to BACKEND_URL (default http://localhost:8000), so local runs need no CORS.
const BASE = (process.env.NEXT_PUBLIC_API_URL || "/api").replace(/\/+$/, "");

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

/** The JSON body, or null for 204/205 or an empty body (GET /call/latest answers 204 when there is no call). */
async function body<T>(r: Response): Promise<T> {
  if (r.status === 204 || r.status === 205) return null as T;
  const text = await r.text();
  return (text.trim() ? JSON.parse(text) : null) as T;
}

export class ApiError extends Error {
  constructor(public status: number, message: string, public offline = false) { super(message); }
}

export const isOfflineError = (e: unknown): boolean => e instanceof ApiError && e.offline;
export const apiErrorText = (e: unknown): string => (isOfflineError(e) ? "Backend offline" : String((e as any)?.message || e));

async function parseFailure(r: Response, method: string, path: string): Promise<ApiError> {
  const raw = await r.text().catch(() => "");
  let detail = "";
  let hasJson = false;
  if (raw.trim()) {
    try {
      const j = JSON.parse(raw);
      hasJson = true;
      detail = typeof j.detail === "string" ? j.detail : JSON.stringify(j.detail ?? j);
    } catch {}
  }
  // When Next.js's /api/* rewrite can't reach localhost:8000, it returns 500 "Internal Server Error" (non-JSON) or 502/503/504
  const offline = r.status >= 502 || (r.status === 500 && !hasJson);
  if (offline) return new ApiError(r.status, "Backend offline", true);
  return new ApiError(r.status, `${method} ${path} -> ${r.status}${detail ? `: ${detail}` : ""}`);
}

export async function api<T = any>(path: string, init: { method?: string; body?: unknown; signal?: AbortSignal } = {}): Promise<T> {
  const method = init.method || "GET";
  if (MOCK) {
    const name = fixtureFor(method, path);
    if (!name) throw new Error(`No fixture for ${method} ${path}`);
    const r = await fetch(`/fixtures/${name}.json`, { signal: init.signal });
    return body<T>(r);
  }
  const headers: Record<string, string> = { "ngrok-skip-browser-warning": "true" }; // skip ngrok's HTML interstitial
  if (init.body) headers["Content-Type"] = "application/json";
  let r: Response;
  try {
    r = await fetch(`${BASE}${path}`, {
      method,
      headers,
      body: init.body ? JSON.stringify(init.body) : undefined,
      signal: init.signal,
    });
  } catch (e: any) {
    if (e?.name === "AbortError") throw e;
    throw new ApiError(0, "Backend offline", true);
  }
  if (!r.ok) throw await parseFailure(r, method, path);
  return body<T>(r);
}

/** multipart POST (e.g. a check image to /call/scan); real backend only */
export async function apiForm<T = any>(path: string, form: FormData): Promise<T> {
  let r: Response;
  try {
    r = await fetch(`${BASE}${path}`, { method: "POST", body: form, headers: { "ngrok-skip-browser-warning": "true" } });
  } catch {
    throw new ApiError(0, "Backend offline", true);
  }
  if (!r.ok) throw await parseFailure(r, "POST", path);
  return body<T>(r);
}

/** Server-sent events (GET /events/stream); null in fixture mode */
export const eventsUrl = () => (MOCK ? null : `${BASE}/events/stream`);

export const usd = (cents: number) =>
  (cents / 100).toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });
