"use client";
import { useEffect, useState } from "react";
import SubmitQr from "../_components/SubmitQr";
import { CallQr } from "./CallSection";
import { useDemo } from "./demo";
import { useStage } from "./stage";

// Presenter controls, only with ?demo=1: reset, previous/next section, the demo's steps, and the QR
// code for judges' attack emails.
export default function DemoPill() {
  const [on, setOn] = useState(false);
  const [qr, setQr] = useState(false);
  const d = useDemo();
  const { go } = useStage();
  useEffect(() => { try { setOn(new URLSearchParams(window.location.search).get("demo") === "1"); } catch {} }, []);
  if (!on) return null;
  const signed = d.intent?.status === "signed" || d.intent?.status === "paid";
  return (
    <>
    <div className="demopill" role="toolbar" aria-label="Demo controls">
      <button className="secondary" onClick={d.reset} disabled={d.busy}>{d.phase === "resetting" ? "Resetting…" : "Reset"}</button>
      <button className="secondary" onClick={() => go(-1)} aria-label="Previous section">↑</button>
      <button className="secondary" onClick={() => go(1)}>Next ↓</button>
      <button className="secondary" onClick={d.openCase} disabled={d.busy}>Open invoice</button>
      <button className="secondary" onClick={d.emailArrives} disabled={d.busy}>Email arrives</button>
      <button className="secondary" onClick={d.newsArrives} disabled={d.busy}>{d.phase === "news" ? "Re-running…" : "News arrives"}</button>
      <button className="secondary" onClick={() => setQr(true)}>Call</button>
      <button className="secondary" onClick={d.sendToPhone} disabled={d.busy || !d.decision || !!d.intent && d.intent.status === "pending"}>Send to phone</button>
      <button className="secondary" onClick={d.runTamper} disabled={d.busy || !signed}>Tamper</button>
      <SubmitQr />
    </div>
    {/* outside the pill: its transform would pin a fixed overlay to the pill */}
    {qr && (
        <div className="qr-pop" onClick={() => setQr(false)} role="dialog" aria-label="QR code for the call page">
          <div>
            <CallQr size={280} />
            <div style={{ fontWeight: 500 }}>Call as Acme</div>
            <div className="muted" style={{ fontSize: 14 }}>{typeof window !== "undefined" ? `${window.location.origin}/call` : "/call"} · tap to close</div>
          </div>
        </div>
      )}
    </>
  );
}
