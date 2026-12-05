"use client";
import { use, useEffect, useState } from "react";
import { approvalItems, buildApproval, type ApprovalModel } from "../../_lib/approval";
import { getCase, getDecision, getIntent, getPolicy, getReconcile, getTrust, tamper } from "../../_lib/client";
import { decide, type SignResult } from "../../_lib/passkeys";
import type { Intent } from "../../_lib/types";
import { useAssistant, usePoll, useScreenContext } from "../../_ui/AppShell";
import { NoteSlot } from "../../_ui/MarginNote";
import { approvalFace, ApprovalView } from "../../_views/views";

// /approve/:id: the approval card. Everything shown comes from the server; the hash of what is shown
// is checked before Face ID (_lib/passkeys.ts). Celia's mood and line follow the design's state table.
export default function IntentPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const assistant = useAssistant();
  const [intent, setIntent] = useState<Intent | null>(null);
  const [model, setModel] = useState<ApprovalModel | null>(null);
  const [refs, setRefs] = useState<{ reconcile?: string; decision?: string; call?: string }>({});
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<SignResult | null>(null);
  const [err, setErr] = useState("");
  const [at, setAt] = useState<string | null>(null);
  const [presenter, setPresenter] = useState(false);

  useEffect(() => {
    setAt(new Date().toISOString()); setPresenter(sessionStorage.getItem("celia_presenter") === "1");
    (async () => {
      try {
        const i = await getIntent(id);
        const [kase, decision, trust] = await Promise.all([getCase(i.case_id).catch(() => null),
          i.decision_id ? getDecision(i.decision_id).catch(() => null) : null, getTrust().catch(() => null)]);
        const [policy, reconcile] = await Promise.all([getPolicy(i, decision, kase).catch(() => undefined),
          getReconcile(i.call_id, i.invoice_id)]);
        setIntent(i); setModel(buildApproval(i, { policy, reconcile, kase, decision, trust }));
        setRefs({ reconcile: i.call_id ? `${i.call_id}:${i.invoice_id}` : undefined, decision: decision?.decision_id, call: i.call_id });
      } catch (e: any) { setErr(String(e?.message || e)); }
    })();
  }, [id]);

  // keep the status fresh (signed elsewhere, presenter reset), but never swap what is on screen mid-decision
  usePoll(async () => { if (!busy && !result && intent) { const now = await getIntent(id); if (now.status !== intent.status) setIntent({ ...intent, status: now.status }); } }, 2000, [busy, result, intent]);

  useScreenContext("approval", intent && model ? approvalItems(intent, model, refs) : []);

  const act = async (d: "approve" | "decline") => {
    if (!intent) return;
    setBusy(true); setResult(await decide(intent, d)); setBusy(false);
  };
  const onTamper = async () => {
    if (!intent) return;
    try {
      const r = await tamper(intent.intent_id);
      if (!r.valid) setResult({ kind: "tampered", displayed: intent, current: { ...intent, total_cents: r.new_value },
        signedHash: r.hash_before, currentHash: r.hash_after });
    } catch (e: any) { setErr(String(e?.message || e)); }
  };

  if (err) return <div className="scr"><h1 className="title">Can&apos;t open this request</h1><p className="red mt8">{err}</p></div>;
  if (!intent || !model) return <div className="scr"><p className="muted" aria-live="polite">Loading…</p></div>;
  const n = assistant.note;
  const face = approvalFace({ open: intent.status === "pending" || intent.status === "needs_approval", model, result, busy,
    reading: assistant.phase === "reading" || (assistant.panelOpen && !assistant.note), note: n ? (n.r.refused === "action_not_allowed" ? "refused" : "note") : null,
    status: intent.status });
  return <ApprovalView intent={intent} model={model} face={face} busy={busy} result={result} at={at} receipt
    callRef={refs.call} onApprove={() => act("approve")} onDecline={() => act("decline")} onAsk={assistant.open}
    onTamper={presenter ? onTamper : undefined} slot={(a) => <NoteSlot anchor={a} />} />;
}
