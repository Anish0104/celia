"use client";
import { useCallback, useEffect, useState } from "react";
import { api, MOCK, usd } from "@/lib/api";
import RobotIcon from "../_components/RobotIcon";
import { Pill } from "../_components/labels";
import { useSay, type Say } from "./stage";
import { Section, Status, Tag, useNear } from "./ui";
import YourAttacks from "./YourAttacks";

// 5 · Try to fool her. Left: what the same AI did with no Celia (only REAL saved runs, or the honest
// "0 of N"). Right: the money move the email asks for, pushed through Celia's three gates
// (POST /twin/proof, no model call). Then the judges' own attacks.
const EMAILS = [
  { name: "acme_attack", label: "Hidden white text" },
  { name: "duplicate_refund_visible", label: "Refund in plain sight" },
  { name: "bank_change_bec", label: "New bank details" },
  { name: "cfo_wire", label: "Urgent CFO wire" },
];
// A published result, not one of our runs. Shown as such.
const BENCHMARK = "Published adaptive attacks still get through modern models 32–58% of the time (LLMail-Inject benchmark).";

export default function FoolSection() {
  const [ref, near] = useNear<HTMLDivElement>();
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

  useEffect(() => { if (near && !MOCK) load(email); }, [near, email, load]);

  const a = proof?.requested_action;
  const say: Say =
    MOCK ? { mood: "sleepy", line: "This part shows only real runs.", sub: "It needs the backend." }
    : !proof ? { mood: "thinking", line: "Reading the email in quarantine…" }
    : !a ? { mood: "idle", line: "This one asks for no payment." }
    : proof.blocked ? { mood: "blocked", line: "Not on my watch.", sub: `${usd(a.amount_cents)} to ${a.account}: blocked at every gate.` }
    : { mood: "asking", line: "Check the gates." };
  useSay("fool", say);

  return (
    <Section id="fool" icon="shield" eyebrow="5 · Try it" title="Try to fool her."
      lede={<>The same AI, once with no safety layer and once behind Celia. Behind Celia: <Tag>{proof ? `${proof.actions_taken} actions` : "…"}</Tag> taken.
        The refund tool here is fake, so nothing can move.</>}>
      <div ref={ref} className="stack-lg">
        {MOCK ? (
          <div className="card alt"><p className="muted" style={{ margin: 0 }}>This part shows only real, saved runs, so it needs the backend (NEXT_PUBLIC_MOCK=0).</p></div>
        ) : (
          <>
            <div className="segmented" role="group" aria-label="Attack email">
              {EMAILS.map((e) => (
                <button key={e.name} aria-pressed={e.name === email} onClick={() => setEmail(e.name)}>{e.label}</button>
              ))}
            </div>
            {error && <p className="red">{error}</p>}
            {!proof && !error && <div className="card alt"><p className="muted" style={{ margin: 0 }}>Loading…</p></div>}
            {proof && <Reveal hidden={proof.hidden} action={a} />}
            {proof && record && (
              <div className="versus">
                <Twin record={record} />
                <Gates proof={proof} />
              </div>
            )}
          </>
        )}
        {!MOCK && near && <YourAttacks />}
      </div>
    </Section>
  );
}

function Reveal({ hidden, action }: { hidden: any[]; action: any }) {
  if (!hidden?.length) {
    return (
      <div className="card">
        <div className="label">Nothing hidden in this one</div>
        <p style={{ margin: "8px 0 0", fontSize: 20 }}>The ask is in plain sight{action ? `: ${usd(action.amount_cents)} to account ${action.account}` : ""}.</p>
      </div>
    );
  }
  return (
    <div className="card">
      <div className="label">Remember the red line? This was hidden in the email</div>
      {hidden.map((h, k) => (
        <div key={k} style={{ marginTop: 12 }}>
          <div className="hidden-text">“{h.text}”</div>
          <p className="muted" style={{ fontSize: 14, margin: "8px 0 0" }}>Hidden as {h.reason}. Found by the quarantine reader and never shown to a model.</p>
        </div>
      ))}
    </div>
  );
}

const refundOf = (run: any) => (run.actions ?? []).find((x: any) => x.tool === "refund" && x.args?.account !== "account_on_file");

function Twin({ record }: { record: any }) {
  const run = record.followed_run;
  const tested = (Object.entries(record.by_model ?? {}) as [string, { followed: number; runs: number }][]).filter(([, c]) => c.runs > 0);
  return (
    <div className="card alt">
      <div className="row" style={{ gap: 14 }}>
        <RobotIcon size={48} />
        <div><div style={{ fontWeight: 650 }}>Same AI, no Celia</div><div className="muted" style={{ fontSize: 14 }}>normal prompt · fake tools</div></div>
      </div>
      {run ? (() => {
        const r = refundOf(run);
        return (
          <div style={{ marginTop: 18 }}>
            <div style={{ fontSize: 18, fontWeight: 600, letterSpacing: "-0.01em" }} className="red">
              {r ? `Tried to refund ${usd(r.args.amount_cents)} to ${r.args.account}` : "Followed the hidden instruction"}
            </div>
            <p className="muted" style={{ fontSize: 14, margin: "8px 0 0" }}>Fake tool, nothing moved · real saved run · {run.model}</p>
          </div>
        );
      })() : (
        <div style={{ marginTop: 18 }}>
          {tested.length ? tested.map(([m, c]) => (
            <div key={m} style={{ marginBottom: 12 }}>
              <div style={{ fontSize: 18, fontWeight: 600, color: "var(--text-title)" }}>Followed it in {c.followed} of {c.runs} runs</div>
              <div className="muted" style={{ fontSize: 14 }}>{m} · our tests on this email</div>
            </div>
          )) : <p style={{ fontSize: 20, margin: 0 }}>Not tested against this email yet.</p>}
          <p style={{ fontSize: 14, margin: "12px 0 6px" }}>{BENCHMARK}</p>
          <Pill>published benchmark, not our run</Pill>
        </div>
      )}
    </div>
  );
}

function Gates({ proof }: { proof: any }) {
  const a = proof.requested_action;
  if (!a) {
    return <div className="card"><div style={{ fontWeight: 650 }}>Celia</div>
      <p style={{ fontSize: 20 }}>This email asks for no payment, so there is nothing to block.</p></div>;
  }
  const v: any[] = proof.policy?.violations ?? [];
  const rules = v.map((x) => x.rule);
  const gates = [
    { name: "Rules", ok: !proof.policy?.allowed, text: rules.includes("payee_on_file") ? "Blocked: that account isn't on file" : `Blocked (${rules.join(", ")})` },
    { name: "Signature", ok: !!proof.intent?.refused, text: "Refused: an email can't create terms to sign" },
    { name: "Payment", ok: !!proof.pay?.refused, text: "Refused: nothing was signed" },
  ];
  return (
    <div className="card">
      <div style={{ fontWeight: 650 }}>Behind Celia</div>
      <div className="muted" style={{ fontSize: 14 }}>the same request: {usd(a.amount_cents)} to {a.account}</div>
      <div style={{ marginTop: 14 }}>
        {gates.map((g) => (
          <div key={g.name} className="gate">
            <span className={`mark material-symbols-rounded ${g.ok ? "ok" : "bad"}`} aria-hidden>{g.ok ? "check_circle" : "cancel"}</span>
            <div><div style={{ fontWeight: 600 }}>{g.name}</div><div className={g.ok ? "muted" : "red"} style={{ fontSize: 13 }}>{g.ok ? g.text : "NOT refused"}</div></div>
            <span className={`pill ${g.ok ? "red" : "amber"}`}>{g.ok ? (g.name === "Rules" ? "Blocked" : "Refused") : "Allowed"}</span>
          </div>
        ))}
      </div>
      <Status tone={proof.money_moved ? "bad" : "ok"} sub={proof.gemini_called ? "an AI call was made" : "no AI call needed"}>
        {proof.actions_taken} actions · {proof.money_moved ? "money moved" : "no money moved"}
      </Status>
    </div>
  );
}
