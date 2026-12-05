"use client";
import { use, useEffect, useState } from "react";
import { api } from "@/lib/api";
import IntentApproval from "../IntentApproval";

// Phone approval for one intent (Anish). Loads GET /intents/{id}, then Touch ID / Face ID signs its hash.
export default function Approve({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const [intent, setIntent] = useState<any>(null);
  const [error, setError] = useState("");
  useEffect(() => { api(`/intents/${id}`).then(setIntent).catch((e) => setError(String(e?.message || e))); }, [id]);
  if (error) return <p className="red">{error}</p>;
  if (!intent) return <p className="muted">Loading…</p>;
  return <IntentApproval intent={intent} />;
}
