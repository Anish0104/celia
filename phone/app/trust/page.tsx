"use client";
import { useState } from "react";
import { approvePromotion, getTrust } from "../_lib/client";
import { usd } from "../_lib/format";
import { confirmWithFaceId } from "../_lib/passkeys";
import type { ContextItem, Trust } from "../_lib/types";
import { usePoll, useScreenContext } from "../_ui/AppShell";
import { TrustView } from "../_views/views";

export default function TrustPage() {
  const [trust, setTrust] = useState<Trust | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  usePoll(async () => { if (!busy) setTrust(await getTrust()); }, 2000, [busy]);
  const tr = { kind: "trust", id: "current" };
  const items: ContextItem[] = trust ? [
    { id: "limit", label: "Limit", value: usd(trust.limit_cents), source: "trust", ref: tr },
    { id: "history", label: "History", value: `${trust.history?.length ?? 0} changes`, source: "trust", ref: tr },
    ...(trust.pending_promotion ? [{ id: "promotion", label: "Pending promotion", value: `to ${usd(trust.pending_promotion.proposed_ceiling_cents)}`, source: "trust" as const, ref: tr }] : []),
    ...(trust.calibration ? [{ id: "calibration", label: "Calibration", value: `coverage ${Math.round(trust.calibration.coverage * 100)}%`, source: "trust" as const, ref: tr }] : []),
  ] : [];
  useScreenContext("trust", items);
  const promote = async () => {
    if (!trust?.pending_promotion) return;
    setBusy(true); setMsg("");
    try {
      await confirmWithFaceId({ action: "approve_promotion", proposed_ceiling_cents: trust.pending_promotion.proposed_ceiling_cents });
      setTrust(await approvePromotion()); setMsg("Approved. Celia's ceiling is raised.");
    } catch (e: any) { setMsg(e?.name === "NotAllowedError" ? "Cancelled." : String(e?.message || e)); } finally { setBusy(false); }
  };
  return trust ? <TrustView trust={trust} onPromote={promote} busy={busy} msg={msg} /> : <div className="scr"><p className="muted">Loading…</p></div>;
}
