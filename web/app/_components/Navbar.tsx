"use client";
import { useCallback, useEffect, useState } from "react";
import ActivityDrawer from "./ActivityDrawer";
import CeliaSVG from "./CeliaSVG";
import { Arrow, Close, Menu } from "./Icons";
import ThemeToggle from "./ThemeToggle";

// Top bar: logo, the story's sections (the one on screen is ink), theme toggle and Activity.
// Transparent at the top; a faint rule appears once you scroll. On phones the links move into a
// full-screen menu that slides in from the right.
const LINKS = [
  { id: "case", label: "The case" }, { id: "think", label: "Thinking" }, { id: "call", label: "Call" }, { id: "approve", label: "Approval" },
  { id: "trust", label: "Trust" }, { id: "fool", label: "Try it" },
];

function ActivityButton({ onClick, tabIndex }: { onClick: () => void; tabIndex?: number }) {
  return <button className="text-btn" onClick={onClick} aria-haspopup="dialog" tabIndex={tabIndex}>Activity <Arrow size={16} /></button>;
}

export default function Navbar() {
  const [active, setActive] = useState<string | null>(null);
  const [scrolled, setScrolled] = useState(false);
  const [menu, setMenu] = useState(false);
  const [drawer, setDrawer] = useState(false);
  const close = useCallback(() => setDrawer(false), []);

  // which story section is on screen (only on "/", where the sections exist)
  useEffect(() => {
    const pick = () => {
      setScrolled(window.scrollY > 8);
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
    <header className={`nav ${scrolled || menu ? "scrolled" : ""}`}>
      <div className="nav-in">
        <a href="/" className="logo" aria-label="Celia, home"><CeliaSVG size={28} still tier={0} />Celia</a>
        <nav className="nav-links" aria-label="Story sections">
          {LINKS.map((l) => (
            <a key={l.id} href={`/#${l.id}`} className={active === l.id ? "active" : ""} aria-current={active === l.id ? "true" : undefined}>{l.label}</a>
          ))}
        </nav>
        <div className="nav-right">
          <ThemeToggle />
          <ActivityButton onClick={() => setDrawer(true)} />
          <button className="icon-btn burger" onClick={() => setMenu(!menu)} aria-label={menu ? "Close menu" : "Open menu"}
            aria-expanded={menu} aria-controls="site-menu">
            {menu ? <Close size={24} /> : <Menu size={24} />}
          </button>
        </div>
      </div>
    </header>
    {/* outside the header so it covers the whole screen */}
    <div id="site-menu" className={`menu ${menu ? "open" : ""}`} aria-hidden={!menu}>
      {LINKS.map((l) => (
        <a key={l.id} className="big-link" href={`/#${l.id}`} onClick={() => setMenu(false)} tabIndex={menu ? 0 : -1}>{l.label}</a>
      ))}
      <ActivityButton onClick={() => { setMenu(false); setDrawer(true); }} tabIndex={menu ? 0 : -1} />
    </div>
    <ActivityDrawer open={drawer} onClose={close} />
    </>
  );
}
