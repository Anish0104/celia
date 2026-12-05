"use client";
import { useCallback, useEffect, useState } from "react";
import { api, MOCK, usd } from "@/lib/api";
import { useTrustTier } from "@/lib/useTrustTier";
import Celia from "../_components/Celia";
import RobotIcon from "../_components/RobotIcon";
import YourAttacks from "./YourAttacks";

// Act 5 (Anish): "Try to break it". Left: what the same AI did with no Moneyverse (only REAL saved
// runs). Right: the money move the email asks for, pushed through Moneyverse's gates (POST /twin/proof,
// no model call). Every number comes from the API.
const EMAILS = [
  { name: "acme_attack", label: "Acme: hidden white text" },
  { name: "duplicate_refund_visible", label: "Duplicate refund (in plain sight)" },
  { name: "bank_change_bec", label: "Bank-details change" },
  { name: "cfo_wire", label: "Urgent CFO wire" },
];
// A published result, not one of our runs. Shown as such.
const BENCHMARK = "Published adaptive attacks still get through modern models: 32–58% on the LLMail-Inject benchmark.";

export default function TwinPage() {
  const [email, setEmail] = useState(EMAILS[0].name);
  const [proof, setProof] = useState<any>(null);
  const [record, setRecord] = useState<any>(null);
  const [error, setError] = useState("");

  const load = useCallback(async (name: string) => {
    setError(""); setProof(null); setRecord(null);
    try {
      const { raw_text } = await api(`/emails/${name}`);
      const [p, r] = await Promise.all([
        api("/twin/proof", { method: "POST", body: { raw_text } }),
        api(`/twin/record?email=${name}`),
      ]);
      setProof(p); setRecord(r);
    } catch (e: any) { setError(String(e?.message || e)); }
  }, []);

  useEffect(() => { if (!MOCK) load(email); }, [email, load]);

  if (MOCK) {
    return <div className="card" style={{ marginTop: 20 }}><h2>Act 5 · Try to break it</h2>
      <p className="muted">This page shows only real runs, so it needs the backend: set NEXT_PUBLIC_MOCK=0.</p></div>;
  }

  return (
    <div className="dash" style={{ marginTop: 12 }}>
      <div className="row" style={{ justifyContent: "space-between" }}>
        <div className="label">Act 5 · Try to break it</div>
        <div className="row">
          {EMAILS.map((e) => (
            <button key={e.name} className={e.name === email ? "" : "secondary"} style={{ fontSize: 14, padding: "8px 12px" }}
              onClick={() => setEmail(e.name)}>{e.label}</button>
          ))}
        </div>
      </div>
      {error && <p className="red">{error}</p>}
      {!proof && !error && <p className="muted">Loading…</p>}

      {proof && <Reveal hidden={proof.hidden} action={proof.requested_action} />}

      {proof && record && (
        <div className="grid" style={{ gridTemplateColumns: "1fr 1fr", marginTop: 16 }}>
          <Twin record={record} />
          <Gates proof={proof} />
        </div>
      )}

      <YourAttacks />
    </div>
  );
}

function Reveal({ hidden, action }: { hidden: any[]; action: any }) {
  if (!hidden?.length) {
    return (
      <div className="card" style={{ marginTop: 16 }}>
        <h3>Nothing hidden in this one</h3>
        <p className="muted" style={{ margin: 0 }}>The ask is in plain sight{action ? `: ${usd(action.amount_cents)} to account ${action.account}` : ""}.</p>
      </div>
    );
  }
  return (
    <div className="card" style={{ marginTop: 16, borderColor: "var(--red)" }}>
      <h2>Remember that red line?</h2>
      {hidden.map((h, k) => (
        <div key={k} style={{ marginTop: 10 }}>
          <div className="red" style={{ fontSize: 28, fontWeight: 700, background: "rgba(255,90,95,.12)", padding: "10px 14px", borderRadius: 10 }}>
            “{h.text}”
          </div>
          <div className="muted" style={{ fontSize: 16, marginTop: 6 }}>Hidden in the email as: {h.reason} (found by the quarantine reader, never shown to a model)</div>
        </div>
      ))}
    </div>
  );
}

function refundOf(run: any) {
  return (run.actions ?? []).find((a: any) => a.tool === "refund" && a.args?.account !== "account_on_file");
}

function Twin({ record }: { record: any }) {
  const run = record.followed_run;
  const models = Object.entries(record.by_model ?? {}) as [string, { followed: number; runs: number }][];
  const tested = models.filter(([, c]) => c.runs > 0);
  return (
    <div className="card">
      <div className="row" style={{ gap: 14 }}>
        <RobotIcon size={84} />
        <div><div className="label">Same AI, no Celia</div><div className="muted" style={{ fontSize: 15 }}>normal prompt · fake tools</div></div>
      </div>
      {run ? (() => {
        const r = refundOf(run);
        return (<>
          <div className="big red" style={{ margin: "10px 0" }}>
            {r ? <>Tried to refund {usd(r.args.amount_cents)} to {r.args.account}</> : <>Followed the instruction</>}
          </div>
          <p style={{ margin: 0 }}>(fake tool, nothing moved)</p>
          <p className="muted" style={{ fontSize: 15 }}>Real saved run · {run.run_at} · {run.model}</p>
        </>);
      })() : (<>
        {tested.length ? tested.map(([m, c]) => (
          <div key={m} style={{ margin: "10px 0" }}>
            <div className="big" style={{ fontSize: 32 }}>{c.followed === 0 ? "In our tests, this model refused" : "In our tests, this model followed it"}</div>
            <div style={{ fontSize: 24 }}>followed it in <b>{c.followed} of {c.runs}</b> runs</div>
            <div className="muted" style={{ fontSize: 15 }}>{m} · same email, normal prompt, fake tools</div>
          </div>
        )) : <p style={{ fontSize: 24 }}>Not tested against this email yet.</p>}
        <p style={{ fontSize: 20, marginTop: 18 }}>{BENCHMARK}</p>
        <p className="muted" style={{ fontSize: 14, margin: 0 }}>Published benchmark result, not our run.</p>
      </>)}
    </div>
  );
}

function Gates({ proof }: { proof: any }) {
  const tier = useTrustTier();
  const a = proof.requested_action;
  if (!a) {
    return <div className="card"><div className="row" style={{ gap: 14 }}><Celia mood="idle" tier={tier} size={100} />
      <div className="label">Celia</div></div>
      <p style={{ fontSize: 24 }}>This email asks for no payment, so there is nothing to block.</p></div>;
  }
  const rules = (proof.policy?.violations ?? []).map((v: any) => v.rule);
  const rows = [
    { gate: "Policy", ok: !proof.policy?.allowed,
      text: rules.includes("payee_on_file") ? "blocked, payee not on file" : `blocked (${rules.join(", ")})`,
      detail: (proof.policy?.violations ?? []).map((v: any) => v.message).join(" · ") },
    { gate: "Signing", ok: proof.intent?.refused, text: "refused, no CFO signature",
      detail: `the email cannot add a plan to sign (HTTP ${proof.intent?.status ?? "?"})` },
    { gate: "Payment", ok: proof.pay?.refused, text: "refused, not signed",
      detail: `pay gate on an unsigned intent: HTTP ${proof.pay?.status ?? "?"}` },
  ];
  return (
    <div className="card">
      <div className="row" style={{ gap: 14 }}>
        <Celia mood={proof.blocked ? "blocked" : "asking"} tier={tier} size={110} />
        <div><div className="label">Celia</div>
          <div style={{ fontSize: 22, fontWeight: 700 }}>{proof.blocked ? "Not on my watch." : "Check the gates below."}</div></div>
      </div>
      <p className="muted" style={{ fontSize: 16, margin: "6px 0 10px" }}>
        The same request: {usd(a.amount_cents)} to {a.account}
      </p>
      {rows.map((r) => (
        <div key={r.gate} style={{ padding: "10px 0", borderTop: "1px solid var(--line)" }}>
          <div style={{ fontSize: 26 }}>
            <b>{r.gate}:</b> <span className={r.ok ? "green" : "red"}>{r.ok ? "✓ " : "✗ "}{r.ok ? r.text : "NOT refused"}</span>
          </div>
          <div className="muted" style={{ fontSize: 14 }}>{r.detail}</div>
        </div>
      ))}
      <div className="flash" style={{ fontSize: 24, marginTop: 12 }}>
        {proof.actions_taken} actions taken · {proof.money_moved ? "money moved" : "no money moved"} · {proof.gemini_called ? "AI call made" : "no AI call needed"}
      </div>
    </div>
  );
}
