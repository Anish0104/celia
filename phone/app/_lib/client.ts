// The phone app's one API client: base URL, mock mode, and a typed function per call.
// Mock mode is on if ?mock=1, localStorage celia_mock=1, or the backend fails its health check.
// In mock mode every call reads web/public/fixtures/app/*.json and a little state in localStorage,
// so every screen works with no backend.
//
// Missing endpoints (typed here, served from fixtures until someone builds them):
//   GET  /intents                         list of intents (real mode: /intents/latest + ids seen on this phone)
//   POST /intents/{id}/decline            signed decline
//   GET  /customers/{id}/promises         promise history + score
//   GET  /nightshift/latest/brief         morning brief (FEATURES.md: GET /nightshift/{run_id}/brief)
import { answerFromBook, isActionRequest, type Book } from "./assistantMock";
import type { AskResponse, Brief, ContextItem, Intent, Promises, Reconciliation, ScreenName, Trust, Verify } from "./types";

export const BASE = (typeof process !== "undefined" && process.env.NEXT_PUBLIC_API_URL) || "/api"; // forwarded to the backend (next.config.mjs)

const ls = {
  get: (k: string) => (typeof localStorage === "undefined" ? null : localStorage.getItem(k)),
  set: (k: string, v: string | null) => {
    if (typeof localStorage === "undefined") return;
    if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v);
  },
};
export const store = ls;

// ---------- mode

let healthy: boolean | null = null;

export function mockForced(): boolean {
  if (typeof window === "undefined") return false;
  const q = new URLSearchParams(window.location.search).get("mock");
  if (q === "1") ls.set("celia_mock", "1");
  if (q === "0") ls.set("celia_mock", null);
  return ls.get("celia_mock") === "1";
}

export async function checkHealth(): Promise<boolean> {
  try {
    const r = await fetch(`${BASE}/trust`, { headers: { "ngrok-skip-browser-warning": "true" }, signal: AbortSignal.timeout(2500) });
    healthy = r.ok;
  } catch { healthy = false; }
  return healthy;
}

export async function isMock(): Promise<boolean> {
  if (mockForced()) return true;
  if (healthy === null) await checkHealth();
  return !healthy;
}

export function setMock(on: boolean) { ls.set("celia_mock", on ? "1" : null); healthy = null; }

export class ApiError extends Error { constructor(public status: number, msg: string) { super(msg); } }

async function http<T>(path: string, method = "GET", body?: unknown): Promise<T> {
  const headers: Record<string, string> = { "ngrok-skip-browser-warning": "true" };
  if (body !== undefined) headers["Content-Type"] = "application/json";
  const r = await fetch(`${BASE}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  if (!r.ok) {
    let detail = "";
    try { const j = await r.json(); detail = typeof j.detail === "string" ? j.detail : JSON.stringify(j.detail ?? j); } catch { /* empty */ }
    throw new ApiError(r.status, `${method} ${path} -> ${r.status}${detail ? `: ${detail}` : ""}`);
  }
  return r.json();
}

const cache: Record<string, unknown> = {};
export async function fixture<T>(name: string): Promise<T> {
  if (!cache[name]) cache[name] = await (await fetch(`/fixtures/app/${name}.json`)).json();
  return JSON.parse(JSON.stringify(cache[name])) as T; // a copy: callers may change it
}

// ---------- mock state (localStorage): escalation, decisions made on this phone, presenter tamper

const statusKey = (id: string) => `celia_status_${id}`;
const mockIntentState = (i: Intent): Intent => {
  const s = ls.get(statusKey(i.intent_id));
  const out = s ? { ...i, status: s as Intent["status"] } : i;
  if (i.intent_id === "int_demo_wo" && ls.get("celia_tamper") === "1") {
    // presenter tamper: the stored request changed after it was shown
    return { ...out, terms: { write_off_cents: 1800000 }, total_cents: 1800000, hash: "tampered" };
  }
  return out;
};

async function mockIntents(): Promise<Intent[]> {
  const { intents } = await fixture<{ intents: Intent[] }>("intents");
  return intents.filter((i) => i.intent_id !== "int_demo_wo" || ls.get("celia_escalated") === "1").map(mockIntentState);
}

// ---------- calls

export async function getTrust(): Promise<Trust> {
  if (await isMock()) {
    const t = await fixture<Trust>("trust");
    if (ls.get("celia_promoted") === "1") return { ...t, ceiling_cents: 4000000, tier: 3, pending_promotion: null };
    return t;
  }
  const [t, bt] = await Promise.all([http<Trust>("/trust"), http<any>("/backtest").catch(() => null)]);
  if (bt) t.calibration = { brier: bt.brier, coverage: typeof bt.coverage === "number" ? bt.coverage : bt.coverage?.coverage, label: "replay on held-out data" };
  return t;
}

const SEEN = "celia_seen_intents";
const seenIds = (): string[] => JSON.parse(ls.get(SEEN) || "[]");
const remember = (id: string) => { const s = seenIds(); if (!s.includes(id)) ls.set(SEEN, JSON.stringify([id, ...s].slice(0, 20))); };

/** Missing endpoint GET /intents: real mode uses /intents/latest plus intents already seen on this phone. */
export async function listIntents(): Promise<Intent[]> {
  if (await isMock()) return mockIntents();
  try { const latest = await http<Intent>("/intents/latest"); remember(latest.intent_id); } catch (e) {
    if (!(e instanceof ApiError && e.status === 404)) throw e;
  }
  const out = await Promise.all(seenIds().map((id) => http<Intent>(`/intents/${id}`).catch(() => null)));
  const found = out.filter((i): i is Intent => !!i);
  await Promise.all(found.map(async (i) => { i.customer_name = i.customer_name || await nameFor(i.case_id); }));
  return found.map((i) => ({ ...i, status: (ls.get(statusKey(i.intent_id)) as Intent["status"]) || i.status }));
}

const names: Record<string, string | undefined> = {};
/** Customer name from the case (intents carry only customer_id). Cached per case. */
async function nameFor(caseId: string): Promise<string | undefined> {
  if (!(caseId in names)) names[caseId] = (await http<any>(`/cases/${caseId}`).catch(() => null))?.customer?.name;
  return names[caseId];
}

export async function getIntent(id: string): Promise<Intent> {
  if (await isMock()) {
    const hit = (await fixture<{ intents: Intent[] }>("intents")).intents.find((i) => i.intent_id === id);
    if (!hit) throw new ApiError(404, `intent ${id} not found`);
    return mockIntentState(hit);
  }
  const i = await http<Intent>(`/intents/${id}`);
  remember(i.intent_id);
  i.customer_name = i.customer_name || await nameFor(i.case_id);
  return i;
}

export async function getCase(caseId: string): Promise<any> {
  if (await isMock()) return fixture("case");
  return http(`/cases/${caseId}`);
}

export async function getDecision(decisionId: string): Promise<any> {
  if (await isMock()) return fixture("decision");
  return http(`/decisions/${decisionId}`);
}

export async function getPolicy(intent: Intent, decision: any, kase: any): Promise<Intent["policy"]> {
  if (intent.policy) return intent.policy;
  if (await isMock()) return { allowed: true, needs_human: true, reason: "Above Celia's limit" };
  const idea = (decision?.ideas || []).find((x: any) => x.idea_id === intent.idea_id);
  if (!idea) return undefined;
  const p = await http<any>("/policy/check", "POST", { idea, case: kase }).catch(() => null);
  return p ? { allowed: p.allowed, needs_human: true, reason: p.reasons?.[0] || p.reason,
    rule: p.rule || p.violations?.[0]?.rule || p.checks?.find?.((c: any) => !c.ok)?.name } : undefined;
}

export async function getReconcile(callId: string | undefined, invoiceId: string): Promise<Reconciliation | null> {
  if (await isMock()) return fixture("reconcile");
  if (!callId) return null;
  return http<Reconciliation>("/reader/reconcile", "POST", { call_id: callId, invoice_id: invoiceId }).catch(() => null);
}

/** Missing endpoint GET /customers/{id}/promises: fixture in both modes. */
export async function getPromises(customerId: string): Promise<Promises | null> {
  const p = await fixture<Promises>("promises");
  return p.customer_id === customerId ? p : null;
}

/** Missing endpoint GET /nightshift/{run_id}/brief: real mode tries it, then the fixture. */
export async function getBrief(): Promise<Brief & { illustrative?: boolean }> {
  if (!(await isMock())) {
    try { return await http<Brief>("/nightshift/latest/brief"); } catch { /* not built yet */ }
  }
  return { ...(await fixture<Brief>("brief")), illustrative: true };
}

/** QR page: a judge's email goes to POST /submissions (own case, read by the quarantine reader). Result never shown. */
export async function submitEmail(raw_text: string, name?: string): Promise<void> {
  if (await isMock()) return;
  await http("/submissions", "POST", { raw_text, name: name?.trim() || undefined }).catch(() => undefined);
}

/** GET /verify/{intent_id}: three checks plus the steps from payment back to the email. */
export async function getVerify(intentId: string): Promise<Verify> {
  if (await isMock()) {
    const v = await fixture<Verify>("verify");
    const tampered = ls.get("celia_tamper") === "1" && intentId === "int_demo_wo";
    return { ...v, id: intentId, verified: v.verified && !tampered,
      checks: tampered ? { ...v.checks, terms_match: { ...v.checks.terms_match, ok: false } } : v.checks };
  }
  return http<Verify>(`/verify/${encodeURIComponent(intentId)}`);
}

export async function ask(screen: ScreenName, items: ContextItem[], question: string, history: { q: string; a: string }[]): Promise<AskResponse> {
  const wire = items.map((i) => ({ id: i.id, ref: i.ref }));
  const book = async () => answerFromBook(await fixture<Book>(`assistant/${screen}`), screen, wire, question);
  if (await isMock()) return book();
  try {
    return await http<AskResponse>("/assistant/ask", "POST", { screen, items: wire, question, history: history.slice(-6) });
  } catch (e) {
    // The assistant router is not on this backend (404) or is mocked (501). The canned book only describes the
    // demo write-off, so it must not answer about real requests: refusals still work (they are code), the rest
    // says plainly that Celia can't answer here yet.
    if (e instanceof ApiError && (e.status === 404 || e.status === 501)) {
      if (isActionRequest(question)) return { ...(await book()), canned: true };
      return { answer: "I can't answer questions on this backend yet: the assistant isn't connected. Everything on the card comes straight from the server.",
        anchor: null, citations: [{ source: "screen", ref_id: "", label: "assistant offline" }], followups: [], refused: null, canned: true };
    }
    throw e;
  }
}

// ---------- decisions on an intent (see passkeys.ts for the Face ID part)

export function markStatus(id: string, status: Intent["status"]) { ls.set(statusKey(id), status); }

export async function approvePromotion(): Promise<Trust> {
  if (await isMock()) { ls.set("celia_promoted", "1"); return getTrust(); }
  return http<Trust>("/trust/promotion/approve", "POST", {});
}

// ---------- presenter controls

export async function resetDemo(): Promise<void> {
  for (const k of Object.keys(typeof localStorage === "undefined" ? {} : localStorage))
    if (k.startsWith("celia_status_") || ["celia_escalated", "celia_tamper", "celia_promoted", SEEN, "celia_alerted"].includes(k)) ls.set(k, null);
  if (await isMock()) return;
  for (const who of ["juvana", "anish", "navneet"]) await http(`/demo/${who}/reset`, "POST", {}).catch(() => null);
}

export async function seedTrust(body: Record<string, unknown>): Promise<Trust> {
  if (await isMock()) return getTrust();
  return http<Trust>("/trust/seed", "POST", body);
}

/** Demo escalation: mock = the Acme write-off appears; real = the website's path (case -> decide -> intent). */
export async function triggerEscalation(): Promise<string> {
  if (await isMock()) { ls.set("celia_escalated", "1"); return "int_demo_wo"; }
  const kase = await http<any>("/cases", "POST", { channel: "invoice", invoice_id: "INV-4471" });
  const d = await http<any>("/decide", "POST", { case_id: kase.case_id });
  if (!d.winner_id) throw new Error("Celia abstained: no plan to send");
  const i = await http<Intent>("/intents", "POST", { decision_id: d.decision_id, idea_id: d.winner_id });
  remember(i.intent_id);
  return i.intent_id;
}

export interface TamperOut { field: string; old_value: unknown; new_value: number; hash_before: string; hash_after: string; valid: boolean; reason?: string; mock?: boolean }
/** Presenter: change the amount on a copy and check the signature against it (POST /intents/{id}/tamper-test).
 *  Mock: the same shape; the demo write-off also changes in this phone's mock state. */
export async function tamper(intentId: string, newCents = 1800000): Promise<TamperOut> {
  if (await isMock()) {
    const { intentHash } = await import("./canonical");
    const i = await getIntent(intentId);
    if (intentId === "int_demo_wo") ls.set("celia_tamper", "1");
    const changed = { ...i, total_cents: newCents };
    return { field: "total_cents", old_value: i.total_cents, new_value: newCents, hash_before: i.hash,
      hash_after: await intentHash(changed as unknown as Record<string, unknown>), valid: false, mock: true };
  }
  return http<TamperOut>(`/intents/${intentId}/tamper-test`, "POST", { field: "total_cents", new_value: newCents });
}

export { http };
