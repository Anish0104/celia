"use client";
import { use, useEffect, useState } from "react";
import Celia, { type Mood } from "@/app/_components/Celia";
import { approvalItems, buildApproval, type ApprovalModel } from "../../_lib/approval";
import { getCase, getDecision, getIntent, getPolicy, getReconcile, getTrust } from "../../_lib/client";
import { decide, type SignResult } from "../../_lib/passkeys";
import type { Intent } from "../../_lib/types";
import { useApp, usePoll, useScreenContext } from "../../_ui/AppShell";
import { ApprovalView } from "../../_views/views";

// /approve/:id: the approval card. Everything shown comes from the server; the hash of what is shown
// is checked before Face ID (lib/passkeys.ts).
export default function IntentPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { openAssistant } = useApp();
  const [intent, setIntent] = useState<Intent | null>(null);
  const [model, setModel] = useState<ApprovalModel | null>(null);
  const [refs, setRefs] = useState<{ reconcile?: string; decision?: string }>({});
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<SignResult | null>(null);
  const [err, setErr] = useState("");

  useEffect(() => {
    (async () => {
      try {
        const i = await getIntent(id);
        const [kase, decision, trust] = await Promise.all([getCase(i.case_id).catch(() => null),
          i.decision_id ? getDecision(i.decision_id).catch(() => null) : null, getTrust().catch(() => null)]);
        const [policy, reconcile] = await Promise.all([getPolicy(i, decision, kase).catch(() => undefined),
          getReconcile(i.call_id, i.invoice_id)]);
        setIntent(i); setModel(buildApproval(i, { policy, reconcile, kase, decision, trust }));
        setRefs({ reconcile: i.call_id ? `${i.call_id}:${i.invoice_id}` : undefined, decision: decision?.decision_id });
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
  const mood: Mood = err ? "sleepy" : !model || busy ? "thinking" : result?.kind === "tampered" ? "blocked"
    : result?.kind === "signed" ? "signed" : intent && (intent.status === "needs_approval" || intent.status === "pending") ? "asking" : "idle";
  const signedApprove = result?.kind === "signed" && result.decision === "approve";
  return (
    <>
      <div className="celia-hero"><Celia mood={mood} size="small" /></div>
      {err ? <p className="red">{err}</p> : !intent || !model ? <p className="muted">Loading…</p> : <>
        <ApprovalView intent={intent} model={model} busy={busy} result={result}
          onApprove={() => act("approve")} onDecline={() => act("decline")} onAsk={openAssistant} />
        {(signedApprove || intent.status === "signed" || intent.status === "paid") &&
          <p className="screen"><a className="button" href={`/verify/${intent.intent_id}`}>Why did this money move? See the receipt</a></p>}
      </>}
    </>
  );
}
