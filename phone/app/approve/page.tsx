"use client";
import { useState } from "react";
import { listIntents } from "../_lib/client";
import { LinkButton } from "../_ui/Button";
import Celia from "../_ui/Celia";
import { usePoll, useScreenContext } from "../_ui/AppShell";
import { needsYou } from "../_views/views";

// /approve: opens the newest request that needs you. Until one exists, waits here (polls every 2 s).
export default function ApproveLatest() {
  const [none, setNone] = useState(false);
  useScreenContext(null, []);
  usePoll(async () => {
    const open = (await listIntents()).filter(needsYou)
      .sort((a, b) => String(b.created_at || "").localeCompare(String(a.created_at || "")));
    if (open[0]) window.location.replace(`/approve/${open[0].intent_id}`);
    else setNone(true);
  }, 2000);
  return (
    <div className="full" style={{ alignItems: "center", textAlign: "center" }}>
      <div className="mt32"><Celia mood={none ? "idle" : "think"} size={88} /></div>
      <h1 className="title mt24">{none ? "Nothing needs you" : "Checking…"}</h1>
      <p className="sub mt8" aria-live="polite">{none ? "Celia's handling it. When something needs your signature, it opens here by itself." : ""}</p>
      <div className="pin-bottom"><LinkButton variant="out" href="/">Open inbox</LinkButton></div>
    </div>
  );
}
