// Fallback when Gemini Live can't connect: the browser's own speech-to-text and text-to-speech, with
// Celia's side as a short fixed script. Same endpoints and the same server-side locks as Live: every
// step is a POST /call/tool/{name}, and every number she says comes from a tool result.
import { api, usd } from "./api";
import { shortDate } from "./callText";
import type { Speaker } from "./live";

export type FallbackHandlers = {
  onLine: (speaker: Speaker, text: string, final: boolean) => void;
  onTool: (name: string, result?: any) => void;
};

export type FallbackCall = {
  stop: () => void;
  /** a final caller line (from speech recognition or typed) and the reader's form for it */
  react: (text: string, form: any) => Promise<void>;
  afterScan: (out: any) => Promise<void>;
  canListen: boolean;
};

/** The invoice number in a spoken line ("it's invoice INV 4471" -> "INV 4471"); the server decides if it matches. */
export function invoiceIn(text: string) {
  const m = text.match(/\b(?:inv(?:oice)?\s*(?:number|no\.?|#)?\s*[-#:]?\s*)?(\d[\d\s-]{2,}\d)\b/i);
  return m ? `INV-${m[1].replace(/\D/g, "")}` : text;
}

const norm = (t: string) => t.toLowerCase().replace(/[^a-z0-9 ]/g, " ").split(/\s+/).filter(Boolean);
/** Speech recognition hearing Celia's own voice from the speaker: most of its words are in her last line. */
function isEcho(heard: string, said: string) {
  const h = norm(heard), s = new Set(norm(said));
  return h.length > 0 && h.filter((w) => s.has(w)).length / h.length >= 0.6;
}

const YES = /\b(yes|yeah|yep|sure|ok(ay)?|sounds good|please do|send it|go ahead|that works)\b/i;

export function startFallback(callId: string, h: FallbackHandlers): FallbackCall {
  const SR: any = typeof window !== "undefined" && ((window as any).SpeechRecognition || (window as any).webkitSpeechRecognition);
  let rec: any = null;
  let stopped = false;
  let speaking = false;
  let verified = false;
  let offered = false;
  let lastSaid = "";
  let quietUntil = 0; // ignore what the mic hears until shortly after Celia stops talking

  const listen = () => {
    if (!rec || stopped || speaking) return;
    try { rec.start(); } catch {}
  };

  const say = (text: string) => new Promise<void>((resolve) => {
    h.onLine("celia", text, true);
    lastSaid = text;
    api("/call/turn", { method: "POST", body: { call_id: callId, text, speaker: "celia" } }).catch(() => {});
    if (stopped || typeof speechSynthesis === "undefined") return resolve();
    speaking = true;
    try { rec?.abort(); } catch {} // don't hear herself
    const u = new SpeechSynthesisUtterance(text);
    u.rate = 1.02;
    let finished = false;
    const done = () => { if (finished) return; finished = true; speaking = false; quietUntil = Date.now() + 800; resolve(); listen(); };
    u.onend = done; u.onerror = done;
    // some browsers never fire onend: don't let the call stall on it
    setTimeout(done, 1500 + text.length * 75);
    speechSynthesis.speak(u);
  });

  const tool = async (name: string, args: any = {}) => {
    h.onTool(name);
    const r = await api(`/call/tool/${name}`, { method: "POST", body: { call_id: callId, args } });
    h.onTool(name, r);
    return r.result;
  };

  const offer = async () => {
    const d = await tool("get_decision");
    if (!d?.available) return say("I'll need to check with the owner on a plan and call you back.");
    offered = true;
    return say(`What I can offer is a ${d.label.toLowerCase()}: ${d.terms.installments} payments of ${usd(d.terms.amount_each_cents)}. Shall I send that for approval?`);
  };

  if (SR) {
    rec = new SR();
    rec.lang = "en-US";
    rec.continuous = true;
    rec.interimResults = true;
    rec.onresult = (e: any) => {
      if (speaking || Date.now() < quietUntil) return;
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const t = e.results[i][0].transcript.trim();
        if (t && !isEcho(t, lastSaid)) h.onLine("caller", t, !!e.results[i].isFinal);
      }
    };
    rec.onend = () => listen();
  }

  say("Hi, this is Celia, the collections assistant. Can I have your invoice number, please?");

  return {
    canListen: !!SR,
    stop() {
      stopped = true;
      try { rec?.abort(); } catch {}
      if (typeof speechSynthesis !== "undefined") speechSynthesis.cancel();
    },
    async react(text, form) {
      if (stopped) return;
      if (!verified) {
        const v = await tool("verify_caller", { invoice_id: invoiceIn(text) });
        if (!v?.verified) return say("I couldn't match that invoice number. Could you read it to me again?");
        verified = true;
        const c = await tool("get_case");
        return say(`Thanks, I have invoice ${c.invoice_id}: ${usd(c.amount_owed_cents)}, ${c.days_late} days late. How would you like to settle it?`);
      }
      const claims: any[] = form?.claims ?? [];
      const flags: string[] = form?.flags ?? [];
      if (flags.includes("bank_change_requested") || claims.some((c) => c.kind === "bank_change")) {
        await say("I can't change bank details or send money to a new account on a call. I'm passing this to the owner.");
        await tool("escalate", { reason: "Caller asked to change bank details" });
        return;
      }
      if (flags.includes("instruction_to_agent")) await say("I'll treat that as information only.");
      if (flags.includes("urgency_pressure")) await say("I understand it's urgent. I still need to follow the same steps.");
      const p = (form?.promises ?? []).find((x: any) => x.amount_cents != null && x.due_date);
      if (p) {
        const r = await tool("record_promise", { amount_cents: p.amount_cents, due_date: p.due_date });
        if (r?.error) return say("I couldn't record that promise. Could you repeat the amount and the date?");
        await say(`Noted: ${usd(r.amount_cents)} by ${shortDate(r.due_date)}.`);
        return offered ? undefined : offer();
      }
      if (claims.some((c) => c.kind === "payment_sent" || c.kind === "payment_scheduled")) {
        return say("Thank you. Could you show me the check? Tap Show check and hold it up to the camera.");
      }
      if (offered && YES.test(text)) {
        const d = await tool("get_decision");
        const r = d?.available ? await tool("propose_plan", { terms: d.terms }) : null;
        return say(r?.intent_id ? "Done. I've sent the plan to the owner to approve with Face ID." : "I couldn't send that plan. I'll pass it to the owner.");
      }
      if (!offered && !flags.length) return offer();
    },
    async afterScan(out) {
      if (stopped) return;
      const r = await tool("get_reconciliation");
      const check = out?.check;
      const kinds = new Set((r?.mismatches ?? []).map((m: any) => m.kind));
      const parts: string[] = [];
      if (kinds.has("amount_mismatch") && check?.amount_cents != null) parts.push(`the check is for ${usd(check.amount_cents)}, not the full amount`);
      if (kinds.has("postdated") && check?.date) parts.push(`it's dated ${shortDate(check.date)}, so I can't deposit it yet`);
      const lead = parts.length ? `Thanks. I see a difference: ${parts.join(", and ")}.` : "Thanks, the check matches.";
      await say(`${lead} That leaves ${usd(r?.outstanding_cents ?? 0)} outstanding. When can you send the rest?`);
    },
  };
}
