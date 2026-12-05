"use client";
import { useCallback, useEffect, useState } from "react";
import ActivityDrawer from "./ActivityDrawer";
import CeliaSVG from "./CeliaSVG";
import ThemeToggle from "./ThemeToggle";

// Top bar: logo, the story's sections (the one on screen is highlighted), theme toggle and the
// Activity pill. On phones the links move into a full-screen menu behind a hamburger.
const LINKS = [
  { id: "case", label: "The case" }, { id: "think", label: "Thinking" }, { id: "approve", label: "Approve" },
  { id: "trust", label: "Trust" }, { id: "fool", label: "Try it" },
];

function ActivityPill({ onClick }: { onClick: () => void }) {
  return (
    <button className="cta-pill" onClick={onClick} aria-haspopup="dialog">
      <span className="dot" aria-hidden><span className="material-symbols-rounded">chevron_right</span></span>Activity
    </button>
  );
}

export default function Navbar() {
  const [active, setActive] = useState<string | null>(null);
  const [menu, setMenu] = useState(false);
  const [drawer, setDrawer] = useState(false);
  const close = useCallback(() => setDrawer(false), []);

  // which story section is on screen (only on "/", where the sections exist)
  useEffect(() => {
    const pick = () => {
      const mark = window.innerHeight * 0.4;
      let cur: string | null = null;
      for (const l of LINKS) {
        const el = document.getElementById(l.id);
        if (el && el.getBoundingClientRect().top <= mark) cur = l.id;
      }
      setActive(cur);
    };
    pick();
    window.addEventListener("scroll", pick, { passive: true });
    return () => window.removeEventListener("scroll", pick);
  }, []);

  useEffect(() => {
    document.body.style.overflow = menu ? "hidden" : "";
    if (!menu) return;
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setMenu(false);
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [menu]);

  return (
    <>
    <header className="nav">
      <div className="nav-in">
        <a href="/" className="logo" aria-label="celia, home"><CeliaSVG size={28} still tier={0} />celia.</a>
        <nav className="nav-links" aria-label="Story sections">
          {LINKS.map((l) => (
            <a key={l.id} href={`/#${l.id}`} className={active === l.id ? "active" : ""} aria-current={active === l.id ? "true" : undefined}>{l.label}</a>
          ))}
        </nav>
        <div className="nav-right">
          <ThemeToggle />
          <ActivityPill onClick={() => setDrawer(true)} />
          <button className={`burger ${menu ? "open" : ""}`} onClick={() => setMenu(!menu)} aria-label={menu ? "Close menu" : "Open menu"}
            aria-expanded={menu} aria-controls="site-menu">
            <span /><span /><span />
          </button>
        </div>
      </div>
    </header>
    {/* outside the header: its backdrop-filter would trap fixed-position children */}
    <div id="site-menu" className={`menu ${menu ? "open" : ""}`} aria-hidden={!menu}>
        {LINKS.map((l) => (
          <a key={l.id} className="big-link" href={`/#${l.id}`} onClick={() => setMenu(false)}>{l.label}</a>
        ))}
        <ActivityPill onClick={() => { setMenu(false); setDrawer(true); }} />
      </div>
    <ActivityDrawer open={drawer} onClose={close} />
    </>
  );
}
