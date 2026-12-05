"use client";
import { useEffect, useState } from "react";
import { triggerEscalation } from "../_lib/client";
import { Check } from "./Icons";

/** "How this works" on the inbox: what Celia is, and the four things to do, in order.
 *  Step 1 has a button that sends a test request, so there is always something to try. Hidden once you tap
 *  "Got it" (localStorage celia_guide_hidden); "How this works" brings it back. */
export default function Guide({ waiting }: { waiting: number }) {
  const [hidden, setHidden] = useState(true);
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  const [err, setErr] = useState("");
  useEffect(() => { setHidden(localStorage.getItem("celia_guide_hidden") === "1"); }, []);
  const hide = (h: boolean) => { setHidden(h); localStorage.setItem("celia_guide_hidden", h ? "1" : "0"); };

  const send = async () => {
    setSending(true); setErr("");
    try { await triggerEscalation(); setSent(true); }
    catch (e: any) { setErr(`Couldn't send one: ${e?.message || e}`); }
    finally { setSending(false); }
  };

  if (hidden) return <button type="button" className="guide-open" onClick={() => hide(false)}>How this works</button>;

  const has = waiting > 0;
  const steps: { title: string; text: string; done?: boolean }[] = [
    { title: "Get a request", done: has, text: has ? "One is waiting under Open, below." : "When your finance AI wants to move money and it's risky, the request lands here." },
    { title: "Open it", text: "Tap the request. Celia shows what she found and what she'd do." },
    { title: "Ask Celia anything", text: "Tap the Celia bar at the top of any screen. She reads the screen and answers." },
    { title: "You decide", text: "Approve with Face ID, or decline. Nothing moves until you sign." },
  ];
  return (
    <section className="guide mt16" aria-labelledby="guide-h">
      <h2 id="guide-h" className="guide-h">How this works</h2>
      <p className="muted" style={{ fontSize: 14, margin: "4px 0 0" }}>
        Your finance AI handles money tasks. Celia checks every one. Small, safe ones she does alone. Anything risky waits here for you.</p>
      <ol className="guide-steps">
        {steps.map((s, i) => (
          <li key={s.title} className={s.done ? "done" : undefined}>
            <span className="n" aria-hidden="true">{s.done ? <Check size={14} /> : i + 1}</span>
            <div><b>{s.title}</b>{s.done && <span className="sr-only"> (done)</span>}<p>{s.text}</p></div>
          </li>))}
      </ol>
      {!has && <button type="button" className="btn lime mt12" onClick={send} disabled={sending || sent}>
        {sending ? "Sending…" : sent ? "Sent. It'll pop up in a moment." : "Send a test request"}</button>}
      {err && <p className="red mt8" style={{ fontSize: 14 }}>{err}</p>}
      <button type="button" className="btn text mt8" onClick={() => hide(true)}>Got it, hide this</button>
    </section>
  );
}
