"use client";
import { useTheme } from "@/lib/theme";

export default function ThemeToggle() {
  const [theme, toggle] = useTheme();
  const dark = theme === "dark";
  return (
    <button className="theme-btn" onClick={toggle} aria-label={dark ? "Switch to light mode" : "Switch to dark mode"} title={dark ? "Light mode" : "Dark mode"}>
      <span className="material-symbols-rounded" aria-hidden>{dark ? "light_mode" : "dark_mode"}</span>
    </button>
  );
}
