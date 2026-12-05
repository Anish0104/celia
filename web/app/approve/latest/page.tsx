"use client";
import { useEffect, useRef, useState } from "react";
import { api, ApiError } from "@/lib/api";
import IntentApproval from "../IntentApproval";
import Celia from "../../_components/Celia";
import { useTrustTier } from "@/lib/useTrustTier";

// Phone approval for whatever intent is newest and still pending (Anish).
// Polls GET /intents/latest every 2 s (fixture intent.json in mock mode), so the phone can sit on
// one URL during the demo.
const POLL_MS = 2000;

export default function ApproveLatest() {
  const [intent, setIntent] = useState<any>(null);
  const [error, setError] = useState("");
  const [finished, setFinished] = useState<string | null>(null); // intent_id just signed here
  const busy = useRef(false);                   // a Touch ID prompt is open: don't switch intents
  const done = useRef<Set<string>>(new Set());  // intents already signed or rejected here
  const shown = useRef<string | null>(null);    // intent_id currently on screen
  const tier = useTrustTier();

  useEffect(() => {
    let stop = false;
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      if (!busy.current) {
        try {
          const next = await api("/intents/latest");
          setError("");
          if (!done.current.has(next.intent_id) && next.intent_id !== shown.current) {
            shown.current = next.intent_id; // a new request arrived: show it fresh
            setIntent(next);
          }
        } catch (e: any) {
          // 404 = nothing pending yet; keep waiting. Anything else: show it, keep polling.
          if (!(e instanceof ApiError && e.status === 404)) setError(String(e?.message || e));
        }
      }
      if (!stop) timer = setTimeout(poll, POLL_MS);
    };
    poll();
    return () => { stop = true; clearTimeout(timer); };
  }, []);

  if (!intent)
    return (
      <div className="phone">
        <div className="card" style={{ textAlign: "center" }}>
          <div style={{ display: "grid", placeItems: "center" }}><Celia mood="sleepy" tier={tier} size={150} /></div>
          <h2 style={{ marginBottom: 4 }}>Nothing to approve</h2>
          <p className="muted" style={{ marginTop: 0 }}>I&apos;ll ask you here when something is over my limit. Checking every 2 seconds.</p>
          {error && <p className="red">{error}</p>}
        </div>
      </div>
    );

  return (
    <>
      <IntentApproval key={intent.intent_id} intent={intent}
        onBusy={(b) => { busy.current = b; }}
        onDone={() => { done.current.add(intent.intent_id); setFinished(intent.intent_id); }} />
      {finished === intent.intent_id && <p className="muted" style={{ textAlign: "center" }}>Waiting for the next request…</p>}
      {error && <p className="red" style={{ textAlign: "center" }}>{error}</p>}
    </>
  );
}
