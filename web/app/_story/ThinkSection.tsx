"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { useTheme } from "@/lib/theme";
import { Pill } from "../_components/labels";
import { useDemo } from "./demo";
import IdeaBars from "./IdeaBars";
import River, { BLOCKED, SERIES } from "./River";
import { useSay, type Say } from "./stage";
import { Section, Status, Tag } from "./ui";

const DEBOUNCE_MS = 300;

// 2 · Celia thinks it through: POST /decide's futures, plans, the risk slider, and abstaining.
export default function ThinkSection() {
  const d = useDemo();
  const [theme] = useTheme();
  const dec = d.decision;
  const [pDefault, setPDefault] = useState<number | null>(null);
  const slots = useRef<string[]>([]); // idea_id order: colour slots fixed on first sight
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(() => { if (!dec) { setPDefault(null); slots.current = []; } }, [dec]);

  const palette = SERIES[theme];
  const colorOf = useCallback((id: string) => {
    let k = slots.current.indexOf(id);
    if (k < 0) { slots.current.push(id); k = slots.current.length - 1; }
    return palette[k % palette.length];
  }, [palette]);

  const onSlide = (v: number) => {
    setPDefault(v);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => d.rerun(v), DEBOUNCE_MS);
  };

  const ideas: any[] = dec?.ideas ?? [];
  ideas.forEach((i) => colorOf(i.idea_id));
  const winner = ideas.find((i) => i.idea_id === dec?.winner_id);
  const labelOf = (id: string) => ideas.find((i) => i.idea_id === id)?.label ?? id;
  const kq = dec?.key_question;
  const shownP = pDefault ?? dec?.assumptions?.p_default ?? null;
  const ranOnArchil = /archil/i.test(String(dec?.ran_on ?? ""));
  const futures = dec ? `${Number(dec.n_futures).toLocaleString()} futures${dec.n_worlds ? ` × ${dec.n_worlds} worlds` : ""}` : "";

  const say: Say =
    d.rerunning || d.phase === "deciding" ? { mood: "thinking", line: "Re-running the futures…" }
    : !dec ? { mood: "idle", line: "I'll think once the email arrives." }
    : dec.abstain ? { mood: "asking", line: "I'm not sure. You decide.", sub: dec.abstain_reason ?? undefined }
    : { mood: "idle", line: `I'd pick: ${winner?.label ?? "the least-regret plan"}.`, sub: `Tested ${ideas.length} plans, ${futures} each.` };
  useSay("think", say);

  return (
    <Section id="think" icon="psychology" eyebrow="2 · Thinking" title="Celia thinks it through."
      lede={<>She plays out each plan in many possible futures and picks the one she&apos;d regret least. Ideas that break a
        rule are greyed out. When she can&apos;t tell, she asks <Tag>one question</Tag> instead of guessing.</>}>
      {!dec && (
        <div className="card alt">
          <p style={{ margin: 0 }} className="muted">Nothing to think about yet.</p>
          <div className="row" style={{ marginTop: 16 }}>
            <button onClick={d.emailArrives} disabled={d.busy}>{d.phase === "deciding" ? "Thinking…" : "The email arrives"}</button>
          </div>
        </div>
      )}

      {dec && (
        <>
          <div className="card">
            <div className="row" style={{ justifyContent: "space-between" }}>
              <div>
                <div className="label">The River of Futures</div>
                <div style={{ fontSize: 18, fontWeight: 600, letterSpacing: "-0.02em", marginTop: 4, color: "var(--text-title)" }}>{futures} per plan</div>
              </div>
              <div className="row" style={{ gap: 6 }}>
                {ranOnArchil && <Pill tone="accent">run on Archil</Pill>}
                {dec.model_version === "fixture" && <Pill>fixture</Pill>}
                <Pill>simulated</Pill>
              </div>
            </div>
            <p className="muted" style={{ fontSize: 14, margin: "8px 0 4px" }}>
              Money recovered over time · each thin line is one possible future · the band holds the middle 80%
            </p>
            <div className="row" style={{ gap: "4px 14px", fontSize: 13, margin: "4px 0 2px" }}>
              {ideas.map((i) => {
                const blocked = i.policy?.allowed === false;
                return (
                  <span key={i.idea_id} style={{ color: blocked ? "var(--muted)" : "var(--text)" }}>
                    <span aria-hidden style={{ color: blocked ? BLOCKED[theme] : colorOf(i.idea_id) }}>●</span> {i.label}{blocked ? " (blocked)" : ""}
                  </span>
                );
              })}
            </div>
            {dec.futures_preview
              ? <River decision={dec} colorOf={colorOf} blocked={BLOCKED[theme]} />
              : <p className="muted">This decision has no futures to draw.</p>}
          </div>

          <IdeaBars decision={dec} colorOf={colorOf} blocked={BLOCKED[theme]} />

          <div className="card">
            <div className="row" style={{ justifyContent: "space-between" }}>
              <label className="label" htmlFor="risk">What if the customer is riskier? Chance they default</label>
              <div style={{ fontSize: 22, fontWeight: 600, fontVariantNumeric: "tabular-nums", color: "var(--text-title)" }}>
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

          {dec.abstain && kq?.text && (
            <div className="card alt" style={{ border: "1px solid var(--amber)" }}>
              <div className="label">The one question that decides it</div>
              <div style={{ fontSize: 22, fontWeight: 600, letterSpacing: "-0.02em", margin: "8px 0", color: "var(--text-title)" }}>{kq.text}</div>
              <div style={{ fontSize: 14 }}>If yes: <b>{labelOf(kq.if_yes)}</b> · If no: <b>{labelOf(kq.if_no)}</b></div>
            </div>
          )}
        </>
      )}
    </Section>
  );
}
