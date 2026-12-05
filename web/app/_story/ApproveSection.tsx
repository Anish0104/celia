"use client";
import { useEffect, useState } from "react";
import QRCode from "qrcode";
import { MOCK, usd } from "@/lib/api";
import { Fingerprint, Pill } from "../_components/labels";
import { overLimit, useDemo } from "./demo";
import { useSay, type Say } from "./stage";
import { CountUp, Section, Status } from "./ui";

// 3 · You approve the exact terms: over Celia's limit -> the phone -> signed -> payment link ->
// installment received (sandbox). Then the tamper test: change the terms after signing.
export default function ApproveSection() {
  const d = useDemo();
  const { decision: dec, intent, payment, outcome, tamper } = d;
  const winner = (dec?.ideas ?? []).find((i: any) => i.idea_id === dec?.winner_id);
  const { req, limit, needs } = overLimit(dec, d.trust);
  const t = intent?.terms;
  const signed = intent?.status === "signed" || intent?.status === "paid";
  const broken = tamper && tamper.valid === false;

  const lt = d.ledgerTamper;
  const chainBroken = lt && !lt.repaired && (lt.chain?.ok ?? lt.verify?.ok) === false;
  const brokenAt = lt?.chain?.broken_at ?? lt?.verify?.first_bad_seq;
  const say: Say =
    d.phase === "sending" ? { mood: "thinking", line: "Writing down the exact terms for you to sign…" }
    : d.phase === "ledger" ? { mood: "thinking", line: "Someone is trying to rewrite the history…" }
    : chainBroken ? { mood: "blocked", line: `History was rewritten. The chain caught it at event #${brokenAt}.` }
    : broken ? { mood: "blocked", line: "The terms changed after signing. The signature broke, so nothing moves." }
    : intent?.status === "invalid" ? { mood: "blocked", line: "That signature doesn't match the terms. Nothing moves." }
    : outcome ? { mood: "signed", line: `Installment 1 received: ${usd(outcome.actual.recovered_cents)}.`, sub: "Sandbox payment · no real money." }
    : signed ? { mood: "signed", line: `Signed by ${intent.signed_by ?? "you"}. Creating the payment link…` }
    : intent?.status === "pending" ? { mood: "asking", line: "Waiting for your Face ID on the phone…", sub: t ? `${t.installments} × ${usd(t.amount_each_cents)}` : undefined }
    : dec?.abstain ? { mood: "asking", line: "I won't pick a plan I'm unsure about." }
    : dec && needs ? { mood: "asking", line: "This is over my limit. I need you." }
    : dec ? { mood: "idle", line: "This one is within my limit." }
    : { mood: "idle", line: "When it's over my limit, I ask you." };
  useSay("approve", say);

  return (
    <Section id="approve" label="Approval" title="You approve the exact terms." mark="exact terms."
      lede={<>Above her limit, Celia stops and asks. You sign the exact plan on your phone with Face ID. Change one cent afterwards
        and the signature breaks.</>}>
      {!dec && <p className="muted" style={{ margin: 0 }}>{d.offline ? "Backend offline." : "Celia hasn't decided anything yet."}</p>}

      {dec && !intent && (
        <div className="card">
          {dec.abstain ? (
            <Status tone="ask" sub="She abstained, so there is no plan to sign. Change the risk above, or decide yourself.">
              I&apos;m not sure. You decide.
            </Status>
          ) : (
            <>
              <div className="label">This plan asks for</div>
              <div className="huge" style={{ margin: "12px 0 16px" }}>{req != null ? <CountUp value={req} /> : "?"}</div>
              <div className="kvrows">
                <div className="kvrow"><span>Celia&apos;s limit</span><span style={{ fontVariantNumeric: "tabular-nums" }}>{limit != null ? <CountUp value={limit} /> : "?"}</span></div>
              </div>
              <div style={{ marginTop: 16 }}>
                {needs
                  ? <Status tone="ask" sub={winner?.label}>Over her limit · needs your signature</Status>
                  : <Status tone="ok" sub={winner?.label}>Within her limit</Status>}
              </div>
              <div className="row" style={{ marginTop: 22 }}>
                <button onClick={d.sendToPhone} disabled={d.busy}>{d.phase === "sending" ? "Sending…" : "Send to my phone"}</button>
              </div>
            </>
          )}
        </div>
      )}

      {intent && (
        <div className="card">
          <div className="row" style={{ justifyContent: "space-between" }}>
            <div className="label">The exact terms</div>
            <Fingerprint hash={intent.hash} ok={!broken && intent.status !== "invalid"} />
          </div>
          <div className="huge" style={{ margin: "12px 0 8px" }}>{t ? `${t.installments} × ${usd(t.amount_each_cents)}` : "—"}</div>
          {t && <div className="muted">every {t.interval_days} days from {t.start_date} · total {usd(intent.total_cents)} · paid to the account on file</div>}

          <div className="stack" style={{ marginTop: 24 }}>
            {intent.status === "pending" && (
              <div className="row" style={{ alignItems: "center", flexWrap: "nowrap" }}>
                {!MOCK && <PhoneQr />}
                <div style={{ flex: 1 }}>
                  <Status tone="ask" sub={MOCK ? "Fixture mode: signing needs the backend." : "Scan to open /approve on the phone, then approve with Face ID."}>
                    Waiting for your Face ID…
                  </Status>
                </div>
              </div>
            )}
            {signed && <Status tone="ok" sub={intent.signed_at}>Approved · signed by {intent.signed_by ?? "you"}</Status>}
            {intent.status === "invalid" && <Status tone="bad">Refused · the signature is invalid, nothing moves</Status>}
            {signed && payment && (
              <p style={{ margin: 0 }}>
                <a href={payment.payment_url}>Payment link created →</a> <Pill>{payment.provider ?? "mock"} · sandbox</Pill>
              </p>
            )}
            {outcome && (
              <Status tone="ok" sub="Sandbox · no real money">Installment 1 received: {usd(outcome.actual.recovered_cents)}</Status>
            )}
          </div>

          {signed && (
            <div style={{ marginTop: 24, paddingTop: 20, borderTop: "1px solid var(--hair)" }}>
              <div className="label">What if someone changes the terms after you sign?</div>
              <div className="row" style={{ marginTop: 12 }}>
                <button className="danger" onClick={d.runTamper} disabled={d.busy}>{d.phase === "tampering" ? "Changing…" : "Tamper with the amount"}</button>
              </div>
              {tamper && (
                <div className="stack" style={{ marginTop: 16 }}>
                  {typeof tamper.old_value === "number" && typeof tamper.new_value === "number" && (
                    <p style={{ margin: 0, fontSize: 18, fontWeight: 500 }}>
                      {tamper.field?.replace(/_/g, " ")}: {usd(tamper.old_value)} → <span className="red">{usd(tamper.new_value)}</span>
                    </p>
                  )}
                  <p className="muted" style={{ margin: 0, fontSize: 15 }}>
                    <Fingerprint hash={tamper.hash_before} /> before · <Fingerprint hash={tamper.hash_after} ok={false} /> after
                  </p>
                  {tamper.valid === false
                    ? <Status tone="bad">Refused · signature invalid, nothing moves</Status>
                    : <Status tone="ask">Unexpected: the signature still verified.</Status>}
                </div>
              )}
            </div>
          )}
        </div>
      )}
      {dec && <LedgerTamper />}
      {d.error && <p className="red" style={{ fontSize: 16 }}>{d.error}</p>}
    </Section>
  );
}

/** QR code for <this origin>/approve, so the approver's phone opens the right page. */
function PhoneQr() {
  const [img, setImg] = useState("");
  useEffect(() => { QRCode.toDataURL(`${window.location.origin}/approve`, { margin: 1, width: 200 }).then(setImg).catch(() => {}); }, []);
  return img ? <img className="qr" src={img} alt="QR code that opens /approve" width={104} height={104} /> : null;
}

/** The ledger's two layers (POST /ledger/tamper): the app's own database user is refused by MongoDB;
 *  an admin who forces the edit is caught by the hash chain. Then Repair (POST /ledger/repair). */
function LedgerTamper() {
  const d = useDemo();
  const lt = d.ledgerTamper;
  const app = lt?.app_attempt;
  const chain = lt ? (lt.chain ?? { ok: lt.verify?.ok, broken_at: lt.verify?.first_bad_seq }) : null;
  const repaired = lt?.repaired;
  return (
    <div className="card alt">
      <div className="label">What if someone rewrites the history afterwards?</div>
      <div className="row" style={{ marginTop: 12 }}>
        <button className="danger" onClick={d.tamperLedger} disabled={d.busy}>{d.phase === "ledger" ? "Rewriting…" : "Rewrite the ledger"}</button>
      </div>
      {lt && (
        <div className="stack" style={{ marginTop: 16 }}>
          {app && (app.blocked
            ? <Status tone="ok" sub={app.why ?? undefined}>Our app tried to change history — refused by MongoDB</Status>
            : <Status tone="ask" sub={app.note ?? app.error ?? undefined}>Our app&apos;s database user was not stopped</Status>)}
          {chain && (chain.ok === false
            ? <Status tone="bad" sub="Every event carries the hash of the one before it, so the edit can't hide.">An admin forced it — caught at event #{chain.broken_at}</Status>
            : <Status tone="ask">Unexpected: the chain still verifies.</Status>)}
          {!repaired && chain?.ok === false && (
            <div className="row"><button className="secondary" onClick={d.repairLedger} disabled={d.busy}>{d.phase === "repairing" ? "Repairing…" : "Repair"}</button></div>
          )}
          {repaired && ((repaired.verify?.ok ?? true)
            ? <Status tone="ok" sub="Demo only: the edited events were put back.">Repaired · the chain verifies again</Status>
            : <Status tone="bad">Repair didn&apos;t restore the chain</Status>)}
        </div>
      )}
    </div>
  );
}
