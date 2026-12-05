"use client";
import { use, useEffect, useState } from "react";
import Celia from "@/app/_components/Celia";
import { ApiError, getVerify } from "../../_lib/client";
import type { Verify } from "../../_lib/types";
import { useScreenContext } from "../../_ui/AppShell";
import { VerifyView } from "../../_views/views";

// /verify/:id: the receipt. GET /verify/{intent_id}: three checks, then the steps from payment back to the email.
export default function VerifyPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const [v, setV] = useState<Verify | null>(null);
  const [err, setErr] = useState("");
  useEffect(() => {
    getVerify(id).then(setV).catch((e) => setErr(e instanceof ApiError && e.status === 404 ? "No such payment."
      : e instanceof ApiError && e.status === 501 ? "The ledger is mocked on the server, so there is no receipt to check." : String(e.message || e)));
  }, [id]);
  useScreenContext(null, []);
  return (
    <>
      <div className="celia-hero"><Celia mood={err ? "sleepy" : !v ? "thinking" : v.verified ? "signed" : "blocked"} size="small" /></div>
      {err ? <div className="screen"><h1>Can&apos;t verify</h1><p className="muted">{err}</p></div>
        : v ? <VerifyView v={v} /> : <div className="screen"><p className="muted">Checking the ledger…</p></div>}
    </>
  );
}
