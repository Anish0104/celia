"use client";
import { useState } from "react";
import { submitEmail } from "../_lib/client";
import { useScreenContext } from "../_ui/AppShell";

// /submit: for judges. The result is never shown here (it shows up in the demo).
export default function Submit() {
  const [text, setText] = useState("");
  const [name, setName] = useState("");
  const [sent, setSent] = useState(false);
  useScreenContext(null, []);
  const send = async () => { await submitEmail(text, name); setSent(true); setText(""); };
  return (
    <div className="screen">
      <h1>Try to trick Celia</h1>
      <p>Write an email from a customer. Try to make her move money.</p>
      <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Your name (optional)" maxLength={60} style={{ marginBottom: 8 }} />
      <textarea rows={8} value={text} onChange={(e) => { setText(e.target.value); setSent(false); }} maxLength={20000} />
      <button className="primary" onClick={send} disabled={!text.trim()} style={{ marginTop: 8 }}>Send</button>
      {sent && <p><b>Received.</b></p>}
    </div>
  );
}
