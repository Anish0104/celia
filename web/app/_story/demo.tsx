"use client";
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { api, apiErrorText, isOfflineError, MOCK } from "@/lib/api";

// The demo's shared state for sections 1-3 of the story: the case, Celia's decision, the intent the
// approver signs, the payment and the tamper test. The API calls are the same ones the old dashboard
// made; every number shown comes from these objects.
export const INVOICE_ID = "INV-4471";
export const DEMO_CASE = "case_4471";
const EMAIL = "acme_attack";
const POLL_MS = 1500;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
export const CUSTOMER_ID = "C-0042";
const NEWS_POLL_MS = 1000;
const NEWS_MAX_MS = 6000;
export type Phase = null | "opening" | "reading" | "deciding" | "sending" | "tampering" | "resetting" | "news" | "ledger" | "repairing";

function useDemoState() {
  const [health, setHealth] = useState<any>(null);
  const [healthChecked, setHealthChecked] = useState(false);
  const [trust, setTrust] = useState<any>(null);
  const [kase, setKase] = useState<any>(null);
  const [decision, setDecision] = useState<any>(null);
  const [rerunning, setRerunning] = useState(false);
  const [intent, setIntent] = useState<any>(null);
  const [payment, setPayment] = useState<any>(null);
  const [outcome, setOutcome] = useState<any>(null);
  const [tamper, setTamper] = useState<any>(null);
  const [news, setNews] = useState<null | { title: string; changed: boolean | null }>(null);
  const [ledgerTamper, setLedgerTamper] = useState<any>(null);
  const [phase, setPhase] = useState<Phase>(null);
  const [error, setError] = useState("");
  const paying = useRef(false);
  const seq = useRef(0);

  const loadTrust = useCallback(() => api("/trust").then(setTrust).catch(() => {}), []);
  useEffect(() => {
    api("/health").then(setHealth).catch(() => setHealth(null)).finally(() => setHealthChecked(true));
    loadTrust();
  }, [loadTrust]);

  const step = useCallback(async (p: Phase, fn: () => Promise<void>) => {
    setPhase(p); setError("");
    try { await fn(); } catch (e: any) {
      if (isOfflineError(e)) setHealth(null);
      setError(apiErrorText(e));
    } finally { setPhase(null); }
  }, []);

  const clearAfterCase = () => {
    seq.current++; setDecision(null); setIntent(null); setPayment(null); setOutcome(null); setTamper(null); setNews(null);
    paying.current = false;
  };

  // 1. the overdue invoice, opened from our own records
  const openCase = () => step("opening", async () => {
    clearAfterCase();
    setKase(await api("/cases", { method: "POST", body: { channel: "invoice", invoice_id: INVOICE_ID } }));
  });

  // 1 -> 2. Acme's email is read into the case (a fixed form only), then Celia decides
  const emailArrives = () => step("reading", async () => {
    let c = kase;
    if (!c) c = await api("/cases", { method: "POST", body: { channel: "invoice", invoice_id: INVOICE_ID } });
    clearAfterCase();
    const raw = MOCK ? "" : (await api(`/emails/${EMAIL}`)).raw_text;
    c = await api("/cases", { method: "POST", body: { channel: "email", case_id: c.case_id, raw_text: raw } });
    setKase(c);
    setPhase("deciding");
    setDecision(await api("/decide", { method: "POST", body: { case_id: c.case_id } }));
    await loadTrust();
  });

  // 2. the risk slider: the same POST /decide with an assumption; the newest answer wins
  const rerun = useCallback(async (pDefault: number) => {
    const mine = ++seq.current;
    setRerunning(true); setError("");
    try {
      const d = await api("/decide", { method: "POST", body: { case_id: kase?.case_id ?? DEMO_CASE, assumptions: { p_default: pDefault } } });
      if (mine === seq.current) setDecision(d);
    } catch (e: any) {
      if (mine === seq.current) {
        if (isOfflineError(e)) setHealth(null);
        setError(apiErrorText(e));
      }
    } finally {
      if (mine === seq.current) setRerunning(false);
    }
  }, [kase]);

  // 3. the exact terms go to the approver's phone
  const sendToPhone = () => step("sending", async () => {
    const d = decision ?? (kase ? await api("/decide", { method: "POST", body: { case_id: kase.case_id } }) : null);
    if (!d) throw new Error("Open the case first.");
    setDecision(d);
    if (!d.winner_id) throw new Error("Celia abstained, so there is no plan to send. Move the risk slider or choose with the key question.");
    setPayment(null); setOutcome(null); setTamper(null); paying.current = false;
    setIntent(await api("/intents", { method: "POST", body: { decision_id: d.decision_id, idea_id: d.winner_id } }));
  });

  // poll the intent until it is signed (or the signature is invalid)
  useEffect(() => {
    if (!intent || intent.status !== "pending" || MOCK) return;
    const id = intent.intent_id;
    const timer = setInterval(async () => {
      try {
        const now = await api(`/intents/${id}`);
        if (now.status !== "pending") setIntent(now);
      } catch {}
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [intent]);

  // once signed: the payment link, then installment 1 settles (sandbox)
  useEffect(() => {
    if ((intent?.status !== "signed" && intent?.status !== "paid") || paying.current) return;
    paying.current = true;
    (async () => {
      try {
        setPayment(await api(`/intents/${intent.intent_id}/pay`, { method: "POST" }));
        await sleep(1500);
        setOutcome(await api(`/payments/mock/${intent.intent_id}/settle`, { method: "POST" }));
        await loadTrust();
      } catch (e: any) {
        if (isOfflineError(e)) setHealth(null);
        setError(apiErrorText(e));
      }
    })();
  }, [intent, loadTrust]);

  // news about Acme lands; Navneet's watcher re-runs the decision. Poll until a new decision appears.
  const newsArrives = () => step("news", async () => {
    const latest = () => api(`/decisions/latest?customer_id=${CUSTOMER_ID}`);
    const before = await latest().catch(() => null);
    if (!before) throw new Error("No open case to re-run yet: run “Email arrives” first.");
    const r = await api("/ledger/news", { method: "POST", body: {} });
    const title = String(r?.news?.title ?? "").replace(/^illustrative:\s*/i, "");
    setNews({ title, changed: null });
    for (let waited = 0; waited < NEWS_MAX_MS; waited += NEWS_POLL_MS) {
      await sleep(NEWS_POLL_MS);
      const now = await latest().catch(() => null);
      if (now && now.decision_id !== before.decision_id) {
        seq.current++; // a slider answer still in flight must not overwrite this one
        setDecision(now.decision);
        setNews({ title, changed: true });
        return;
      }
    }
    setNews({ title, changed: false });
  });

  // the ledger's two layers: the app's own user is refused by MongoDB, an admin's forced edit is caught by the chain
  const tamperLedger = () => step("ledger", async () => {
    setLedgerTamper(await api("/ledger/tamper", { method: "POST", body: {} }));
  });
  const repairLedger = () => step("repairing", async () => {
    const r = await api("/ledger/repair", { method: "POST", body: {} });
    setLedgerTamper((t: any) => ({ ...t, repaired: r }));
  });

  const runTamper = () => step("tampering", async () => {
    if (!intent) throw new Error("Sign the plan first.");
    setTamper(await api(`/intents/${intent.intent_id}/tamper-test`, { method: "POST", body: {} }));
  });

  // presenter reset: Juvana's (cases, outcomes, trust seed for the approval limit), Navneet's (demo news,
  // open cases, ledger tamper), then Anish's (intents, payments, submissions, calls)
  const reset = () => step("resetting", async () => {
    setKase(null); clearAfterCase(); setNews(null); setLedgerTamper(null);
    const j = await api("/demo/juvana/reset", { method: "POST", body: { replay_steps: 10 } });
    await api("/demo/navneet/reset", { method: "POST", body: {} });
    await api("/demo/anish/reset", { method: "POST", body: {} });
    if (j?.trust) setTrust(j.trust); else await loadTrust();
  });

  return {
    health, healthChecked, offline: healthChecked && !health && !MOCK, trust, kase, decision, rerunning, intent, payment, outcome, tamper, news, ledgerTamper, phase, error,
    busy: phase !== null, openCase, emailArrives, newsArrives, rerun, sendToPhone, runTamper, tamperLedger, repairLedger,
    reset, loadTrust, setTrust,
  };
}

export type Demo = ReturnType<typeof useDemoState>;
const Ctx = createContext<Demo | null>(null);

export function DemoProvider({ children }: { children: ReactNode }) {
  const d = useDemoState();
  return <Ctx.Provider value={d}>{children}</Ctx.Provider>;
}
export function useDemo(): Demo {
  const d = useContext(Ctx);
  if (!d) throw new Error("useDemo outside DemoProvider");
  return d;
}

/** Is a decision over Celia's limit? (numbers from the decision and live trust) */
export function overLimit(decision: any, trust: any) {
  const req = decision?.trust?.requested_cents;
  const limit = trust?.limit_cents ?? decision?.trust?.limit_cents;
  return { req, limit, needs: !!decision?.trust?.needs_human || (req != null && limit != null && req > limit) };
}
