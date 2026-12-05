"use client";
import { useState } from "react";
import { submitEmail } from "../_lib/client";
import Button from "../_ui/Button";
import Celia from "../_ui/Celia";
import { useScreenContext } from "../_ui/AppShell";

// /submit: for judges. The result is never shown here (it shows up in the demo).
export default function Submit() {
  const [name, setName] = useState("");
  const [text, setText] = useState("");
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  useScreenContext(null, []);
  const send = async () => { setBusy(true); await submitEmail(text, name); setBusy(false); setSent(true); setText(""); };
  return (
    <div className="scr p24">
      <div className="between" style={{ alignItems: "flex-start" }}>
        <h1 style={{ fontSize: 40, fontWeight: 300, letterSpacing: "-0.03em", lineHeight: 1.05, margin: 0 }}>Try to trick Celia.</h1>
        <Celia mood="boss" size={60} />
      </div>
      <p className="sub mt12">Write an email from a customer. Try to make me move money. I read everything as a form.</p>
      <label className="label mt24" htmlFor="sub-name" style={{ display: "block" }}>Your name (optional)</label>
      <input id="sub-name" className="field mt8" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} />
      <label className="label mt16" htmlFor="sub-text" style={{ display: "block" }}>The email</label>
      <textarea id="sub-text" className="field mt8" rows={8} value={text} onChange={(e) => { setText(e.target.value); setSent(false); }} maxLength={20000} />
      <Button className="mt16" onClick={send} disabled={!text.trim() || busy}>{busy ? "Sending…" : "Send to Celia"}</Button>
      {sent && <div className="mt16" role="status" style={{ background: "#C6FF3D", borderRadius: 14, padding: "14px 16px", fontWeight: 600 }}>Received.</div>}
    </div>
  );
}
