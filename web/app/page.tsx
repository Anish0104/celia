"use client";
import { MotionConfig } from "framer-motion";
import { MOCK } from "@/lib/api";
import { Pill } from "./_components/labels";
import ApproveSection from "./_story/ApproveSection";
import CaseSection from "./_story/CaseSection";
import DemoPill from "./_story/DemoPill";
import { DemoProvider, useDemo } from "./_story/demo";
import FoolSection from "./_story/FoolSection";
import { StageCelia, StageProvider, useSay, type Say } from "./_story/stage";
import ThinkSection from "./_story/ThinkSection";
import TrustSection from "./_story/TrustSection";
import { Rise } from "./_story/ui";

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
      <div className="story">
        <main>
          <Intro />
          <CaseSection />
          <ThinkSection />
          <ApproveSection />
          <TrustSection />
          <FoolSection />
          <Closing />
        </main>
        <StageCelia fallbackTier={d.trust?.tier} />
      </div>
      <DemoPill />
    </>
  );
}

function Intro() {
  const d = useDemo();
  const say: Say =
    d.healthChecked && !d.health && !MOCK ? { mood: "sleepy", line: "I can't reach my backend yet.", sub: "Start the API, then reload." }
    : MOCK ? { mood: "sleepy", line: "I'm showing sample data.", sub: "Fixture mode." }
    : { mood: "idle", line: "Hi, I'm Celia." };
  useSay("intro", say);
  return (
    <section id="intro" className="hero">
      <Rise>
        <div className="eyebrow">Celia · a safety layer for finance agents</div>
        <h1 className="headline">AI that moves money, with someone watching.</h1>
        <p className="lede">
          Celia sits between an AI agent and your money. She tests every idea, keeps to rules written in code,
          and asks you to sign anything over her limit. Here is one late invoice, start to finish.
        </p>
        <div className="row hero-cta">
          <button onClick={() => document.getElementById("case")?.scrollIntoView({ behavior: "smooth" })}>Start the story</button>
          <Pill>demo · fictional customer · sandbox payments</Pill>
          {MOCK && <Pill>fixture data</Pill>}
        </div>
      </Rise>
    </section>
  );
}

function Closing() {
  const d = useDemo();
  useSay("closing", { mood: "idle", line: "Thanks for watching." , tier: d.trust?.tier });
  return (
    <section id="closing" className="closing">
      <Rise><h2 className="headline">Bold enough to act.<br />Safe enough to trust.</h2></Rise>
    </section>
  );
}
