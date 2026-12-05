"use client";
import { useEffect, useState } from "react";
import SubmitQr from "../_components/SubmitQr";
import { useDemo } from "./demo";
import { useStage } from "./stage";

// Presenter controls, only with ?demo=1: reset, previous/next section, the demo's steps, and the QR
// code for judges' attack emails.
export default function DemoPill() {
  const [on, setOn] = useState(false);
  const d = useDemo();
  const { go } = useStage();
  useEffect(() => { try { setOn(new URLSearchParams(window.location.search).get("demo") === "1"); } catch {} }, []);
  if (!on) return null;
  const signed = d.intent?.status === "signed" || d.intent?.status === "paid";
  return (
    <div className="demopill" role="toolbar" aria-label="Demo controls">
      <button className="secondary" onClick={d.reset} disabled={d.busy}>{d.phase === "resetting" ? "Resetting…" : "Reset"}</button>
      <button className="secondary" onClick={() => go(-1)} aria-label="Previous section">↑</button>
      <button className="secondary" onClick={() => go(1)}>Next ↓</button>
      <button className="secondary" onClick={d.openCase} disabled={d.busy}>Open invoice</button>
      <button className="secondary" onClick={d.emailArrives} disabled={d.busy}>Email arrives</button>
      <button className="secondary" onClick={d.sendToPhone} disabled={d.busy || !d.decision || !!d.intent && d.intent.status === "pending"}>Send to phone</button>
      <button className="secondary" onClick={d.runTamper} disabled={d.busy || !signed}>Tamper</button>
      <SubmitQr />
    </div>
  );
}
