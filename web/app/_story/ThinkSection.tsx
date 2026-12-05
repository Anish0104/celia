"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { Pill } from "../_components/labels";
import { useDemo } from "./demo";
import IdeaBars from "./IdeaBars";
import River, { seriesStyle, Swatch, type SeriesStyle } from "./River";
import { useSay, type Say } from "./stage";
import { Section, Status } from "./ui";

const DEBOUNCE_MS = 300;

// 2 · Celia thinks it through: POST /decide's futures, plans, the risk slider, and abstaining.
export default function ThinkSection() {
  const d = useDemo();
  const dec = d.decision;
  const [pDefault, setPDefault] = useState<number | null>(null);
  const slots = useRef<string[]>([]); // idea_id order: line styles fixed on first sight
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(() => { if (!dec) { setPDefault(null); slots.current = []; } }, [dec]);

  const slotOf = useCallback((id: string) => {
    let k = slots.current.indexOf(id);
    if (k < 0) { slots.current.push(id); k = slots.current.length - 1; }
    return k;
  }, []);
  // the winner is the one accent line; the others are grey, told apart by dash and label
  const styleOf = useCallback((i: any): SeriesStyle =>
    seriesStyle(slotOf(i.idea_id), !dec?.abstain && i.idea_id === dec?.winner_id, i.policy?.allowed === false), [slotOf, dec]);

  const onSlide = (v: number) => {
    setPDefault(v);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => d.rerun(v), DEBOUNCE_MS);
  };

  const ideas: any[] = dec?.ideas ?? [];
  ideas.forEach((i) => slotOf(i.idea_id));
  const winner = ideas.find((i) => i.idea_id === dec?.winner_id);
  const labelOf = (id: string) => ideas.find((i) => i.idea_id === id)?.label ?? id;
  const kq = dec?.key_question;
  const shownP = pDefault ?? dec?.assumptions?.p_default ?? null;
  const ranOnArchil = /archil/i.test(String(dec?.ran_on ?? ""));
  const futures = dec ? `${Number(dec.n_futures).toLocaleString()} futures${dec.n_worlds ? ` × ${dec.n_worlds} worlds` : ""}` : "";

  const news = d.news;
  const say: Say =
    d.phase === "news" ? { mood: "thinking", line: "News about Acme. Re-running the futures…" }
    : news?.changed && kq?.text ? { mood: "asking", line: kq.text, sub: "News changed my mind." }
    : news?.changed ? { mood: "asking", line: "News changed my mind.", sub: winner ? `Now: ${winner.label}.` : undefined }
    : d.rerunning || d.phase === "deciding" ? { mood: "thinking", line: "Re-running the futures…" }
    : !dec ? { mood: "idle", line: "I'll think once the email arrives." }
    : dec.abstain ? { mood: "asking", line: "I'm not sure. You decide.", sub: dec.abstain_reason ?? undefined }
    : { mood: "idle", line: `I'd pick: ${winner?.label ?? "the least-regret plan"}.`, sub: `Tested ${ideas.length} plans, ${futures} each.` };
  useSay("think", say);

  return (
    <Section id="think" label="Thinking" title="Celia thinks it through." mark="thinks it"
      lede={<>She plays out each plan in many possible futures and picks the one she&apos;d regret least. Ideas that break a rule are greyed out. When she can&apos;t
        tell, she asks one question instead of guessing.</>}>
      {!dec && (
        <>
          <p style={{ margin: 0 }} className="muted">{d.offline ? "Backend offline." : "Nothing to think about yet."}</p>
          <div className="row">
            <button onClick={d.emailArrives} disabled={d.busy || d.offline}>{d.phase === "deciding" ? "Thinking…" : "The email arrives"}</button>
          </div>
        </>
      )}

      {dec && (
        <>
          {news && <NewsRow news={news} rerunning={d.phase === "news"} />}
          <div>
            <div className="row" style={{ justifyContent: "space-between" }}>
              <div className="label">The River of Futures</div>
              <div className="row" style={{ gap: 6 }}>
                {ranOnArchil && <Pill>run on Archil</Pill>}
                {dec.model_version === "fixture" && <Pill>fixture</Pill>}
                <Pill>simulated</Pill>
              </div>
            </div>
            <div style={{ fontSize: 22, fontWeight: 300, letterSpacing: "-0.01em", marginTop: 6 }}>{futures} per plan</div>
            <p className="muted" style={{ fontSize: 15, margin: "6px 0 10px" }}>
              Money recovered over time · each thin line is one possible future · the band holds the middle 80%
            </p>
            <div className="legend">
              {ideas.map((i) => {
                const blocked = i.policy?.allowed === false;
                return (
                  <span key={i.idea_id} style={{ color: blocked ? "var(--ink-soft)" : "var(--ink)" }}>
                    <Swatch s={styleOf(i)} />{i.label}{blocked ? " (blocked)" : ""}
                  </span>
                );
              })}
            </div>
            {dec.futures_preview
              ? <River decision={dec} styleOf={styleOf} />
              : <p className="muted">This decision has no futures to draw.</p>}
          </div>

          <IdeaBars decision={dec} styleOf={styleOf} />

          <div className="card alt">
            <div className="row" style={{ justifyContent: "space-between" }}>
              <label className="label" htmlFor="risk">What if the customer is riskier? Chance they default</label>
              <div style={{ fontSize: 22, fontWeight: 300, fontVariantNumeric: "tabular-nums" }}>
                {shownP != null ? `${Math.round(shownP * 100)}%` : "Celia's estimate"}
              </div>
            </div>
            <input id="risk" type="range" min={0} max={0.3} step={0.01} value={shownP ?? 0.05}
              onChange={(e) => onSlide(Number(e.target.value))} style={{ width: "100%", height: 28, marginTop: 8 }} />
            <div className="row muted" style={{ justifyContent: "space-between", fontSize: 13 }}><span>0%</span><span>30%</span></div>
          </div>

          {dec.abstain
            ? <Status tone="ask" sub={dec.abstain_reason}>I&apos;m not sure. You decide.</Status>
            : winner && <Status tone="ok" sub={dec.explanation}>Least regret: {winner.label}</Status>}

          {(dec.abstain || news?.changed) && kq?.text && (
            <div className="card key-question">
              <div className="label">The one question that decides it</div>
              <div style={{ fontSize: 22, fontWeight: 400, letterSpacing: "-0.01em", lineHeight: 1.3, margin: "8px 0", color: "var(--ink)" }}>{kq.text}</div>
              <div style={{ fontSize: 15 }}>If yes: <b style={{ fontWeight: 500 }}>{labelOf(kq.if_yes)}</b> · If no: <b style={{ fontWeight: 500 }}>{labelOf(kq.if_no)}</b></div>
            </div>
          )}
        </>
      )}
    </Section>
  );
}

/** "News changed my mind": the headline that triggered the re-run, tagged as illustrative. */
function NewsRow({ news, rerunning }: { news: { title: string; changed: boolean | null }; rerunning: boolean }) {
  const head = news.changed ? "News changed my mind" : rerunning || news.changed === null ? "News arrived · re-running…" : "News arrived · same plan";
  return (
    <Status tone="ask" sub={<>{news.title} <Pill>Illustrative</Pill></>}>{head}</Status>
  );
}
