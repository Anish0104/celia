"use client";
import { useState } from "react";
import Celia from "@/app/_components/Celia";
import { listIntents } from "../_lib/client";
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
    <div className="screen" style={{ textAlign: "center" }}>
      <div className="celia-hero"><Celia mood={none ? "sleepy" : "thinking"} size="medium" /></div>
      <h1>{none ? "Nothing needs you" : "Checking…"}</h1>
      <p className="muted">{none ? "Celia's handling it. When something needs your signature it opens here by itself." : ""}</p>
      <p><a href="/">Inbox</a></p>
    </div>
  );
}
