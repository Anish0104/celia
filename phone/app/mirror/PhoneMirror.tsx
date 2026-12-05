"use client";
// Phone mirror for the website: the current approval card at phone size, read-only, for the audience.
// Usage on any website page:  import PhoneMirror from "@/app/mirror/PhoneMirror";  <PhoneMirror />
// Polls the same intent the phone shows (newest one needing approval), every 2 s.
import { useEffect, useState } from "react";
import "../app.css";
import { buildApproval, type ApprovalModel } from "../_lib/approval";
import { getCase, getDecision, getPolicy, getReconcile, getTrust, listIntents } from "../_lib/client";
import type { Intent } from "../_lib/types";
import { ApprovalView } from "../_views/views";

export default function PhoneMirror({ intentId }: { intentId?: string }) {
  const [view, setView] = useState<{ intent: Intent; model: ApprovalModel } | null>(null);
  useEffect(() => {
    let stop = false, timer: ReturnType<typeof setTimeout>;
    const tick = async () => {
      try {
        const all = await listIntents();
        const i = all.find((x) => x.intent_id === intentId) ?? all.find((x) => x.status === "needs_approval" || x.status === "pending")
          ?? all.find((x) => x.status === "signed" || x.status === "declined");
        if (i) {
          const [kase, decision, trust] = await Promise.all([getCase(i.case_id).catch(() => null),
            i.decision_id ? getDecision(i.decision_id).catch(() => null) : null, getTrust().catch(() => null)]);
          const [policy, reconcile] = await Promise.all([getPolicy(i, decision, kase).catch(() => undefined), getReconcile(i.call_id, i.invoice_id)]);
          if (!stop) setView({ intent: i, model: buildApproval(i, { policy, reconcile, kase, decision, trust }) });
        } else if (!stop) setView(null);
      } catch { /* keep the last frame */ }
      if (!stop) timer = setTimeout(tick, 2000);
    };
    tick();
    return () => { stop = true; clearTimeout(timer); };
  }, [intentId]);
  return (
    <div className="phone-mirror" aria-label="The CFO's phone">
      <div className="celia-app"><div className="frame">
        {view ? <ApprovalView intent={view.intent} model={view.model} readOnly /> : <p className="empty">Nothing needs you. Celia&apos;s handling it.</p>}
      </div></div>
    </div>
  );
}
