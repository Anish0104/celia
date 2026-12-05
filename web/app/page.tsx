"use client";
import { useEffect, useState } from "react";
import { MotionConfig } from "framer-motion";
import { MOCK } from "@/lib/api";
import Celia from "./_components/Celia";
import TrustRings from "./_components/TrustRings";
import ApproveSection from "./_story/ApproveSection";
import CallSection from "./_story/CallSection";
import CaseSection from "./_story/CaseSection";
import DemoPill from "./_story/DemoPill";
import { DemoProvider, useDemo } from "./_story/demo";
import FoolSection from "./_story/FoolSection";
import { StageCelia, StageProvider, useSay, type Say } from "./_story/stage";
import ThinkSection from "./_story/ThinkSection";
import TrustSection from "./_story/TrustSection";
import { FadeUp, Reveal } from "./_story/ui";
import { Arrow } from "./_components/Icons";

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
            <CallSection />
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

/** Celia's hero size: min(30vh, 300px) on desktop, 180px on phones, so "Meet Celia." and the first
 *  line of the statement sit above the fold (1440x900, 1280x720). The rings scale with her. */
function useHeroSize() {
  const [px, setPx] = useState(270);
  useEffect(() => {
    const on = () => {
      const w = window.innerWidth, h = window.innerHeight;
      setPx(w <= 768 ? 180 : Math.round(Math.min(h * 0.3, 300)));
    };
    on();
    window.addEventListener("resize", on);
    return () => window.removeEventListener("resize", on);
  }, []);
  return px;
}

function Intro() {
  const d = useDemo();
  const size = useHeroSize();
  const say: Say =
    d.healthChecked && !d.health && !MOCK ? { mood: "sleepy", line: "I can't reach my backend yet.", sub: "Start the API, then reload." }
    : MOCK ? { mood: "sleepy", line: "I'm showing sample data.", sub: "Fixture mode." }
    : { mood: "idle", line: "Hi, I'm Celia." };
  useSay("intro", say);
  return (
    <section id="intro" className="hero">
      <div className="hero-celia" style={{ width: size, height: size, margin: `${Math.round(size * 0.33)}px 0 ${Math.round(size * 0.36)}px` }}>
        <TrustRings tier={d.trust?.tier} size={size} />
        <Celia mood={say.mood} tier={d.trust?.tier} size={size} />
      </div>
      <Reveal as="h1" className="display" pre={2}
        text="Meet Celia. She checks every move your finance AI wants to make before any money moves." />
      <FadeUp>
        <div className="hero-links">
          <a href="#case">See how it works <Arrow /></a>
          <a href="#fool">Try to fool her <Arrow /></a>
        </div>
        {(MOCK || (d.healthChecked && !d.health)) && <p className="hero-note">{say.line} {say.sub}</p>}
      </FadeUp>
    </section>
  );
}

function Closing() {
  const d = useDemo();
  useSay("closing", { mood: "idle", line: "Thanks for watching.", tier: d.trust?.tier });
  return (
    <section id="closing" className="closing">
      <Reveal text="Bold enough to act. Safe enough to trust." />
    </section>
  );
}
