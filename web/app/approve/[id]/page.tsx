"use client";
import { use, useEffect, useState } from "react";
import { api, apiErrorText, isOfflineError } from "@/lib/api";
import IntentApproval from "../IntentApproval";

// Phone approval for one intent (Anish). Loads GET /intents/{id}, then Touch ID / Face ID signs its hash.
export default function Approve({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const [intent, setIntent] = useState<any>(null);
  const [offline, setOffline] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    api(`/intents/${id}`).then(setIntent).catch((e) => {
      if (isOfflineError(e)) setOffline(true);
      else setError(apiErrorText(e));
    });
  }, [id]);
  if (offline) return <div className="phone"><p className="muted">Backend offline.</p></div>;
  if (error) return <div className="phone"><p className="red">{error}</p></div>;
  if (!intent) return <div className="phone"><p className="muted">Loading…</p></div>;
  return <IntentApproval intent={intent} />;
}
