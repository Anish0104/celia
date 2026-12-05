import type { ReactNode } from "react";
import { Home, Phone, Shield, Sun } from "./Icons";

const TABS: { href: string; label: string; icon: ReactNode; match: RegExp }[] = [
  { href: "/", label: "Home", icon: <Home />, match: /^\/(customer\/.*)?$/ },
  { href: "/brief", label: "Brief", icon: <Sun />, match: /^\/brief/ },
  { href: "/trust", label: "Trust", icon: <Shield />, match: /^\/trust/ },
  { href: "/call", label: "Call", icon: <Phone />, match: /^\/call/ },
];

/** Screens with the tab bar: the main places you move between. Single tasks (approve, sign up, welcome) have none. */
export const TAB_PATHS = /^\/(brief|trust|call|customer\/[^/]+|verify\/[^/]+)?$/;

/** Bottom navigation, always labelled, so it's clear where you are and how to get back. */
export default function TabBar({ path }: { path: string }) {
  return (
    <nav className="tabbar" aria-label="Main">
      {TABS.map((t) => {
        const on = t.match.test(path);
        return (
          <a key={t.href} href={t.href} className={on ? "on" : undefined} aria-current={on ? "page" : undefined}>
            {t.icon}<span>{t.label}</span>
          </a>
        );
      })}
    </nav>
  );
}
