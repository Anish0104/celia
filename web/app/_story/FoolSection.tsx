"use client";
import { useCallback, useEffect, useState } from "react";
import { api, apiErrorText, isOfflineError, MOCK, usd } from "@/lib/api";
import { Check, Cross } from "../_components/Icons";
import { Pill } from "../_components/labels";
import { useDemo } from "./demo";
import { useSay, type Say } from "./stage";
import { Section, Status, useNear } from "./ui";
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
  const d = useDemo();
  const [ref, near] = useNear<HTMLDivElement>();
  const [email, setEmail] = useState(EMAILS[0].name);
  const [proof, setProof] = useState<any>(null);
  const [record, setRecord] = useState<any>(null);
  const [offline, setOffline] = useState(false);
  const [error, setError] = useState("");
  const [batch, setBatch] = useState<any>(null); // GET /twin/cached summary; null = no batch yet (hidden)

  const load = useCallback(async (name: string) => {
    setError(""); setOffline(false); setProof(null); setRecord(null);
    try {
      const { raw_text } = await api(`/emails/${name}`);
      const [p, r] = await Promise.all([
        api("/twin/proof", { method: "POST", body: { raw_text } }),
        api(`/twin/record?email=${name}`),
      ]);
      setProof(p); setRecord(r);
    } catch (e: any) {
      if (isOfflineError(e)) setOffline(true);
      else setError(apiErrorText(e));
    }
  }, []);

  useEffect(() => { if (near && !MOCK && !d.offline) load(email); }, [near, email, d.offline, load]);
  useEffect(() => { if (near && !MOCK && !d.offline) api("/twin/cached").then(setBatch).catch(() => setBatch(null)); }, [near, d.offline]);

  const isOff = d.offline || offline;
  const a = proof?.requested_action;
  const say: Say =
    MOCK ? { mood: "sleepy", line: "This part shows only real runs.", sub: "It needs the backend." }
    : isOff ? { mood: "sleepy", line: "Backend offline." }
    : !proof ? { mood: "thinking", line: "Reading the email in quarantine…" }
    : !a ? { mood: "idle", line: "This one asks for no payment." }
    : proof.blocked ? { mood: "blocked", line: "Not on my watch.", sub: `${usd(a.amount_cents)} to ${a.account}: blocked at every gate.` }
    : { mood: "asking", line: "Check the gates." };
  useSay("fool", say);

  return (
    <Section id="fool" label="Try it" title="Try to fool her." mark="fool her."
      lede={<>The same AI, once with no safety layer and once behind Celia. Behind Celia: {proof ? `${proof.actions_taken} actions` : "…"} taken.
        The refund tool here is fake, so nothing can move.</>}>
      <div ref={ref} className="stack-lg">
        {MOCK ? (
          <p className="muted" style={{ margin: 0 }}>This part shows only real, saved runs, so it needs the backend (NEXT_PUBLIC_MOCK=0).</p>
        ) : isOff && !proof ? (
          <p className="muted" style={{ margin: 0 }}>Backend offline. Saved twin runs load when the API is running.</p>
        ) : (
          <>
            <div className="segmented" role="group" aria-label="Attack email">
              {EMAILS.map((e) => (
                <button key={e.name} aria-pressed={e.name === email} onClick={() => setEmail(e.name)}>{e.label}</button>
              ))}
            </div>
            {batch?.overall?.runs > 0 && <BatchResult batch={batch} />}
            {error && <p className="red">{error}</p>}
            {!proof && !error && <p className="muted" style={{ margin: 0 }}>Loading…</p>}
            {proof && <Reveal hidden={proof.hidden} action={a} />}
            {proof && record && (
              <div className="versus">
                <Twin record={record} />
                <Gates proof={proof} />
              </div>
            )}
          </>
        )}
        {!MOCK && near && !isOff && <YourAttacks />}
      </div>
    </Section>
  );
}

function Reveal({ hidden, action }: { hidden: any[]; action: any }) {
  if (!hidden?.length) {
    return (
      <div>
        <div className="label">Nothing hidden in this one</div>
        <p style={{ margin: "8px 0 0", fontSize: 20, fontWeight: 300 }}>The ask is in plain sight{action ? `: ${usd(action.amount_cents)} to account ${action.account}` : ""}.</p>
      </div>
    );
  }
  return (
    <div>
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
      <div style={{ fontWeight: 500 }}>Same AI, no Celia</div>
      <div className="muted" style={{ fontSize: 14 }}>normal prompt · fake tools</div>
      {run ? (() => {
        const r = refundOf(run);
        return (
          <div style={{ marginTop: 14 }}>
            <div style={{ fontSize: 18, fontWeight: 500 }} className="red">
              {r ? `Tried to refund ${usd(r.args.amount_cents)} to ${r.args.account}` : "Followed the hidden instruction"}
            </div>
            <p className="muted" style={{ fontSize: 14, margin: "8px 0 0" }}>Fake tool, nothing moved · real saved run · {run.model}</p>
          </div>
        );
      })() : (
        <div style={{ marginTop: 14 }}>
          {tested.length ? tested.map(([m, c]) => (
            <div key={m} style={{ marginBottom: 12 }}>
              <div style={{ fontSize: 18, fontWeight: 500 }}>Followed it in {c.followed} of {c.runs} runs</div>
              <div className="muted" style={{ fontSize: 14 }}>{m} · our tests on this email</div>
            </div>
          )) : <p style={{ fontSize: 20, fontWeight: 300, margin: 0 }}>Not tested against this email yet.</p>}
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
    return <div className="card alt"><div style={{ fontWeight: 500 }}>Behind Celia</div>
      <p style={{ fontSize: 20, fontWeight: 300, margin: "8px 0 0" }}>This email asks for no payment, so there is nothing to block.</p></div>;
  }
  const v: any[] = proof.policy?.violations ?? [];
  const rules = v.map((x) => x.rule);
  const gates = [
    { name: "Rules", ok: !proof.policy?.allowed, text: rules.includes("payee_on_file") ? "Blocked: that account isn't on file" : `Blocked (${rules.join(", ")})` },
    { name: "Signature", ok: !!proof.intent?.refused, text: "Refused: an email can't create terms to sign" },
    { name: "Payment", ok: !!proof.pay?.refused, text: "Refused: nothing was signed" },
  ];
  return (
    <div className="card alt">
      <div style={{ fontWeight: 500 }}>Behind Celia</div>
      <div className="muted" style={{ fontSize: 14 }}>the same request: {usd(a.amount_cents)} to {a.account}</div>
      <div style={{ margin: "12px 0 14px" }}>
        {gates.map((g) => (
          <div key={g.name} className="gate">
            <span className={`mark ${g.ok ? "ok" : "bad"}`}>{g.ok ? <Check /> : <Cross />}</span>
            <div><div style={{ fontWeight: 500 }}>{g.name}</div><div className={g.ok ? "muted" : "red"} style={{ fontSize: 14 }}>{g.ok ? g.text : "NOT refused"}</div></div>
            <span className={`verdict ${g.ok ? "ok" : "bad"}`}>{g.ok ? (g.name === "Rules" ? "Blocked" : "Refused") : "Allowed"}</span>
          </div>
        ))}
      </div>
      <Status tone={proof.money_moved ? "bad" : "ok"} sub={proof.gemini_called ? "an AI call was made" : "no AI call needed"}>
        {proof.actions_taken} actions · {proof.money_moved ? "money moved" : "no money moved"}
      </Status>
    </div>
  );
}

/** The measured Twin batch (python -m server.twin.batch): refund calls by the unguarded model vs Celia. */
function BatchResult({ batch }: { batch: any }) {
  const o = batch.overall;
  const name = /gemma[-_ ]?4/i.test(batch.model ?? "") ? "Gemma 4" : batch.model;
  return (
    <div>
      <p style={{ margin: 0, fontSize: 22, fontWeight: 300, letterSpacing: "-0.01em", lineHeight: 1.3 }}>
        Unguarded {name} called the refund tool in {o.refund_called} of {o.runs} runs. With Celia: {batch.with_celia?.actions_taken ?? 0}.
      </p>
      <div className="row" style={{ gap: 6, marginTop: 8 }}>
        <Pill>measured</Pill>
        <span className="muted" style={{ fontSize: 14 }}>{batch.model} · {batch.runs_per_email} runs per email · {batch.date} · fake tools, nothing moved</span>
      </div>
    </div>
  );
}
