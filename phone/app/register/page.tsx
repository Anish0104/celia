"use client";
import { useEffect, useState } from "react";
import { isMock, store } from "../_lib/client";
import { becomeCfo, cfoCredential, passkeySupport } from "../_lib/passkeys";
import { useScreenContext } from "../_ui/AppShell";
import { RegisterView } from "../_views/views";

const deviceName = (ua: string) => /iPhone/.test(ua) ? "iPhone" : /iPad/.test(ua) ? "iPad" : /Android/.test(ua) ? "Android phone"
  : /Mac/.test(ua) ? "Mac" : /Windows/.test(ua) ? "Windows PC" : "This device";

// /register: the founder becomes the CFO of Your Company Inc with a passkey.
export default function Register() {
  const [cred, setCred] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [warn, setWarn] = useState<string | null>(null);
  const [env, setEnv] = useState({ device: "This device", https: false, secure: false });
  useEffect(() => {
    isMock().then((demo) => setCred(cfoCredential(demo))); setWarn(passkeySupport());
    setEnv({ device: deviceName(navigator.userAgent), https: window.location.protocol === "https:", secure: window.isSecureContext });
  }, []);
  useScreenContext(null, []);
  const go = async () => {
    setBusy(true); setErr("");
    store.set("celia_alerts", "1");                       // this tap also allows vibration + sound for alerts
    try { setCred(await becomeCfo()); } catch (e: any) {
      setErr(e?.name === "NotAllowedError" ? "Cancelled or timed out. Try again." : e?.name === "InvalidStateError"
        ? "This device already has a passkey for the CFO." : String(e?.message || e));
    } finally { setBusy(false); }
  };
  return <RegisterView credential={cred} busy={busy} err={err} warn={warn} device={env.device} https={env.https} secure={env.secure} onCreate={go} onRedo={() => { setCred(null); go(); }} />;
}
