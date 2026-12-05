"use client";
import { MotionConfig } from "framer-motion";
import { MOCK } from "@/lib/api";
import Celia from "./_components/Celia";
import TrustRings from "./_components/TrustRings";
import ApproveSection from "./_story/ApproveSection";
import CaseSection from "./_story/CaseSection";
import DemoPill from "./_story/DemoPill";
import { DemoProvider, useDemo } from "./_story/demo";
import FoolSection from "./_story/FoolSection";
import { StageCelia, StageProvider, useNarrow, useSay, type Say } from "./_story/stage";
import ThinkSection from "./_story/ThinkSection";
import TrustSection from "./_story/TrustSection";
import { Rise, Tag } from "./_story/ui";

// "/": the whole demo as one scrolling story, with one Celia beside it reacting to the section in
// view. Arrow keys move between sections; ?demo=1 shows the presenter's controls.
export default function Story() {
  return (
    <MotionConfig reducedMotion="user">
      <DemoProvider>
        <StageProvider>
          <Page />
        </StageProvider>
      </DemoProvider>
    </MotionConfig>
  );
}

function Page() {
  const d = useDemo();
  return (
    <>
      <main>
        <Intro />
      <div className="story">
        <div>
          <CaseSection />
          <ThinkSection />
          <ApproveSection />
          <TrustSection />
          <FoolSection />
          <Closing />
        </div>
        <StageCelia fallbackTier={d.trust?.tier} />
      </div>
      </main>
      <DemoPill />
    </>
  );
}

// sparkles around Celia in the hero: [left %, top %, size px, delay s]
const SPARKLES: [number, number, number, number][] = [
  [8, 18, 10, 0], [18, 62, 7, 1.1], [26, 8, 6, 2.2], [14, 88, 9, 0.6], [34, 92, 6, 1.8], [40, 2, 8, 2.6],
  [62, 4, 7, 0.9], [72, 90, 10, 1.4], [84, 12, 8, 0.3], [90, 58, 12, 2.0], [80, 80, 6, 2.8], [96, 30, 7, 1.6],
];

function Intro() {
  const d = useDemo();
  const narrow = useNarrow("(max-width: 768px)");
  const say: Say =
    d.healthChecked && !d.health && !MOCK ? { mood: "sleepy", line: "I can't reach my backend yet.", sub: "Start the API, then reload." }
    : MOCK ? { mood: "sleepy", line: "I'm showing sample data.", sub: "Fixture mode." }
    : { mood: "idle", line: "Hi, I'm Celia." };
  useSay("intro", say);
  return (
    <section id="intro" className="hero">
      <div className="hero-col">
        <p className="hero-lead">A late invoice just came in…</p>
        <div className="title-wrap">
          <span className="deco deco-1 material-symbols-rounded grad-ic outlined" aria-hidden>shield</span>
          <h1 className="hero-title">Meet Celia.</h1>
          <span className="deco deco-2 material-symbols-rounded grad-ic outlined" aria-hidden>favorite</span>
        </div>
        <p className="hero-sub">
          She checks every move your finance AI makes. Anything over her limit needs your <Tag>sign</Tag>, and she only
          gets more <Tag>freedom</Tag> by earning it.
        </p>
        {(MOCK || (d.healthChecked && !d.health)) && <p className="hero-note">{say.line} {say.sub}</p>}

        <div className="hero-celia">
          <TrustRings tier={d.trust?.tier} />
          <span className="celia-glow" aria-hidden />
          <div className="sparkles" aria-hidden>
            {SPARKLES.map(([x, y, s, delay], k) => (
              <svg key={k} viewBox="0 0 10 10" width={s} height={s} style={{ left: `${x}%`, top: `${y}%`, animationDelay: `${delay}s` }}>
                <path d="M5 0 C5.6 3.6 6.4 4.4 10 5 C6.4 5.6 5.6 6.4 5 10 C4.4 6.4 3.6 5.6 0 5 C3.6 4.4 4.4 3.6 5 0Z" />
              </svg>
            ))}
          </div>
          <Celia mood={say.mood} tier={d.trust?.tier} size={narrow ? 190 : 260} />
        </div>

        <div className="hero-actions">
          <a className="action-card" href="#case">
            <span className="ac-l">
              <span className="ac-ic" aria-hidden><span className="material-symbols-rounded">play_arrow</span></span>
              <span><span className="ac-title" style={{ display: "block" }}>See it work</span><span className="ac-sub">One late invoice, start to finish</span></span>
            </span>
            <span className="chev" aria-hidden>›</span>
          </a>
          <a className="action-card" href="#fool">
            <span className="ac-l">
              <span className="ac-ic" aria-hidden><span className="material-symbols-rounded">shield</span></span>
              <span><span className="ac-title" style={{ display: "block" }}>Try to fool her</span><span className="ac-sub">Send her a tricky email from your phone</span></span>
            </span>
            <span className="chev" aria-hidden>›</span>
          </a>
        </div>
      </div>
    </section>
  );
}

function Closing() {
  const d = useDemo();
  useSay("closing", { mood: "idle", line: "Thanks for watching.", tier: d.trust?.tier });
  return (
    <section id="closing" className="closing">
      <Rise>
        <span className="heart material-symbols-rounded grad-ic outlined" aria-hidden>favorite</span>
        <h2>Bold enough to act.<br />Safe enough to trust.</h2>
      </Rise>
    </section>
  );
}
