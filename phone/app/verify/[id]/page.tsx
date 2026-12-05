"use client";
import { use, useEffect, useState } from "react";
import { ApiError, getVerify } from "../../_lib/client";
import type { Verify } from "../../_lib/types";
import Celia from "../../_ui/Celia";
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
  if (v) return <VerifyView v={v} />;
  return (
    <div className="scr">
      <div className="between" style={{ alignItems: "flex-start" }}>
        <div><p className="eyebrow">Why this money moved</p><h1 className="title mt8">{err ? "Can't verify" : "Checking the ledger…"}</h1>
          {err && <p className="muted mt8">{err}</p>}</div>
        <Celia mood={err ? "idle" : "think"} size={48} />
      </div>
    </div>
  );
}
