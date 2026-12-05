"use client";
import { useEffect, useState } from "react";
import Celia from "@/app/_components/Celia";
import { store } from "../_lib/client";
import { becomeCfo, cfoCredential, passkeySupport } from "../_lib/passkeys";
import { useScreenContext } from "../_ui/AppShell";

// /register: the founder becomes the CFO of Your Company Inc with a passkey.
export default function Register() {
  const [cred, setCred] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [warn, setWarn] = useState<string | null>(null);
  useEffect(() => { setCred(cfoCredential()); setWarn(passkeySupport()); }, []);
  useScreenContext(null, []);
  const go = async () => {
    setBusy(true); setErr("");
    store.set("celia_alerts", "1");                       // this tap also allows vibration + sound for alerts
    try { setCred(await becomeCfo()); } catch (e: any) {
      setErr(e?.name === "NotAllowedError" ? "Cancelled or timed out. Try again." : e?.name === "InvalidStateError"
        ? "This device already has a passkey for the CFO." : String(e?.message || e));
    } finally { setBusy(false); }
  };
  if (cred) return <div className="screen"><div className="celia-hero"><Celia mood="signed" size="medium" /></div><h1>You&apos;re the CFO.</h1>
    <p>Your passkey for Your Company Inc is on this device. When something needs you, Celia asks here.</p>
    <a className="button primary" href="/">Go to inbox</a></div>;
  return (
    <div className="screen">
      <div className="celia-hero"><Celia mood={busy ? "thinking" : err ? "blocked" : "idle"} size="medium" /></div>
      <h1>Become the CFO of Your Company Inc</h1>
      <p>Celia can act alone up to her earned limit. Anything above it, every write-off and every promotion needs your Face ID.</p>
      {warn && <p className="red">{warn}</p>}
      <button className="primary" onClick={go} disabled={busy || !!warn}>{busy ? "Waiting for Face ID…" : "Create passkey"}</button>
      {err && <p className="red">{err}</p>}
    </div>
  );
}
